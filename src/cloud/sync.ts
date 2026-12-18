import { getTableColumns, getTableName } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

import {
  applyPulledDiveCenters,
  applyPulledDiveSites,
  clearDiveCenterDirtyFlags,
  clearDiveSiteDirtyFlags,
  countPendingDiveCenters,
  countPendingDiveSites,
  diveCenterMergeTargets,
  diveSiteMergeTargets,
  pendingDiveCenters,
  pendingDiveSites,
} from '../db/catalogue';
import {
  applyPulledCertifications,
  clearCertificationDirtyFlags,
  countPendingCertifications,
  pendingCertifications,
  tombstoneAllCertifications,
} from '../db/certifications';
import {
  applyPushedRows,
  stampLocalWrite,
  type LocalWriteStamp,
  type PushableTable,
  type PushedRow,
  type PushPage,
} from '../db/dirty';
import {
  applyPulledDiveSamples,
  clearDiveSampleDirtyFlags,
  countPendingDiveSamples,
  pendingDiveSamples,
  tombstoneAllDiveSamples,
  tombstoneSamplesOfDeletedDives,
} from '../db/diveSamples';
import {
  applyPulledDives,
  clearDiveDirtyFlags,
  countPendingDives,
  pendingDives,
  repointDivesToSurvivors,
  tombstoneAllDives,
} from '../db/dives';
import {
  applyPulledGearItems,
  clearGearItemDirtyFlags,
  countPendingGearItems,
  pendingGearItems,
  tombstoneAllGearItems,
} from '../db/gearItems';
import {
  applyPulledPlaceVersions,
  clearPlaceVersionDirtyFlags,
  countPendingPlaceVersions,
  pendingPlaceVersions,
  tombstoneAllPlaceVersions,
} from '../db/placeVersions';
import { applyPulledRegions } from '../db/regions';
import { setSuspended, setTrusted } from '../db/settings';
import { countQueuedSuggestions } from '../db/suggestionQueue';
import { certifications, diveCenters, diveRegions, diveSamples, diveSites, dives, gearItems, placeVersions } from '../db/schema';
import {
  forgetGuestCataloguePull,
  forgetPull,
  getGuestCataloguePosition,
  getGuestCatalogueWatermark,
  getLastPulledAt,
  getPullPosition,
  recordGuestCataloguePosition,
  recordGuestCataloguePull,
  recordPull,
  recordPullPosition,
  forgetStartOverOwed,
  getLogbookOwner,
  getStartOverOwed,
} from '../db/syncState';
import type { Db } from '../db/types';
import type { AccountClient } from './accountClient';
import { sendQueuedReports } from './reports';
import { sendQueuedSuggestions } from './suggestions';
import type { DiveRegion } from '../domain/types';

/**
 * **DESIGN.md §7's protocol, on the client: one push, then one pull.**
 *
 * `supabase/migrations/20260902090300_sync_rpcs.sql` is the other half of this file and was
 * written first; every rule below is the client's side of a sentence stated there. §4.1 makes
 * this module the owner of *a sync cycle* — what goes up, what comes down, in what order, and
 * what is written down afterwards. It owns no row: every write goes through `db/dives.ts`,
 * `db/catalogue.ts` and `db/syncState.ts`, which own their tables, or — for a push's answer (#54)
 * — through `db/dirty.ts`'s `applyPushedRows`, the flag mechanism those owners share.
 *
 * ── **No round trip has ever been performed from this repository** ────────────────────────
 *
 * Nobody working here has credentials for the owner's Supabase project and none will be added
 * (`supabase/README.md`). What the tests below this file exercise is a **fake** RPC pair — a
 * hand-written `push_changes`/`pull_changes` that answers in the shape the SQL renders — plus
 * a real in-memory SQLite database with the real migrations on it. So the *client* is
 * executed, thoroughly; the agreement between the two halves is checked by reading the SQL
 * (`sync.parity.test.ts`, `src/db/syncRpcParity.test.ts`); and whether Postgres accepts any of
 * it is still unknown to everyone. The first person to sign in is the first to find out.
 *
 * ── The five ways this fails, none of which raises anything ───────────────────────────────
 *
 * 1. **A timestamp respelled on the way in or out.** §7.2: the upsert compares `updated_at` as
 *    a *string*, and `public.iso_z` exists so both sides spell an instant the same way. A
 *    `new Date(value).toISOString()` anywhere between the socket and SQLite would look like a
 *    tidy-up and would decide conflicts by string order over two different spellings — the
 *    wrong device winning, quietly, on rows nobody is watching. **This module contains no
 *    `Date` at all**, and `sync.test.ts` asserts that against the file's own source, because
 *    it is a property of the text rather than of any one call.
 * 2. **A watermark the client invented.** §7.3: `last_pulled_at` is whatever the response
 *    said. The server deliberately hands back a stamp a minute behind its own clock (M2b), so
 *    "correcting" it — rounding it, re-parsing it, replacing it with `Date.now()` — steps the
 *    watermark past rows that were never delivered, and they are then skipped on every future
 *    pull, permanently.
 * 3. **A pulled row that arrives dirty**, which pushes itself straight back for ever. The
 *    types the repositories take (`PulledDive`, `PulledSite`, …) have nowhere to say it and
 *    `applyPulledRows` writes `false` regardless; this file strips the column on the way in as
 *    well, so it cannot even be carried.
 * 4. **A flag cleared for a row the server never took, or for one edited mid-push.** Both are
 *    the diver's data stranded on one phone. The first is why only ids the response actually
 *    returned are cleared; the second is `clearDirtyFlags`' whole reason for taking the clock
 *    the row was pushed at (db/dirty.ts).
 * 5. **`created_at` rewritten**, which reorders same-day untimed dives (§2.5). The server
 *    never restamps it and neither does this — the wire mapping below copies every column
 *    verbatim rather than choosing a few.
 *
 * ── One rule that is not about correctness ────────────────────────────────────────────────
 *
 * §1: "sync failures never block logging." A cycle that fails throws, leaves the flag of every row
 * the server has not acknowledged where it was, never moves the watermark forward, and is retried by whatever called it. (A position the
 * server refuses takes the watermark with it: `pullPages`.) Nothing here catches its own errors to
 * keep a screen quiet — that decision belongs to the caller, and §7.5's triggers and pending
 * indicator are the task after this one.
 */

/** The two RPCs §5 lists, named once so a typo cannot reach two call sites differently. */
export const PUSH_RPC = 'push_changes';
export const PULL_RPC = 'pull_changes';
export const STANDING_RPC = 'my_standing';
/** A guest's catalogue download (#28) — `pullCatalogue` below. */
export const PULL_CATALOGUE_RPC = 'pull_catalogue';
/** The server's half of a start over (#194) — `sendOwedStartOver` below. */
export const START_OVER_RPC = 'start_over';

/**
 * How many rows a pull asks for at a time, counted across all tables (#76).
 *
 * Measured on the project on 2026-12-02, with the first load in: a page of 500 places takes the
 * server about 0.15 s and travels as about 35 kB. A guest's request may take 3 s there, and the whole
 * catalogue in one took 2.4 s, so one more load would have passed the limit.
 */
export const PULL_PAGE_SIZE = 500;

/**
 * How much one push call carries (#114): the rows' own JSON in bytes as it travels (UTF-8), and new
 * sites.
 *
 * Measured on the project on 2026-12-06, each push rolled back. A signed-in call may take 8 s there,
 * and the server's time grows faster than the request: 2 MB of profiles took 0.9 s, 4 MB 3.3–6.2 s,
 * 8 MB 15 s, and 4.5 MB of dives with their profiles 8.7 s. Reading the request comes on top: through
 * the REST gateway a 2 MB body reached the function within an anonymous call's 3 s and an 8 MB one did
 * not. A part of a million bytes takes the server about half a second, which leaves room for a busy
 * server and for reading the request.
 *
 * **Bytes, not characters** (`utf8Bytes`): a letter with a diacritic travels as two bytes and one in
 * another script as three, so a count of characters would let a part of notes in Japanese grow to
 * three times the size it was measured at.
 */
export const PUSH_PART_BYTES = 1_000_000;

/**
 * A site arriving is checked for duplicates one by one (§5, M2q), so sites cost the server by number
 * rather than by size: on the project 50 new sites took 1.1 s, 100 took 3.4 s and 200 took 10.7 s.
 */
export const PUSH_PART_SITES = 50;

/**
 * How many rows still owed a push reads at a time (#114), so the phone has read no more than the part
 * it is filling and one page, rather than its whole push set: a guest signing in with years of
 * imported dives would otherwise hold every row and every profile at once.
 *
 * Ten, because the biggest row a phone holds is a profile, and ten hour-long profiles at a sample a
 * second come to about a part. Each page is one read along the id's index (`pendingPage`).
 */
export const PUSH_PAGE_ROWS = 10;

/**
 * A table the protocol carries, and the four things a cycle does with it — read the push set,
 * clear the flags afterwards, apply what came back, and count what is still owed.
 *
 * Every one of them is a function belonging to the table's own repository (§4.1); this file
 * holds the *list*, not the implementations, so another synced table is one entry here and no
 * new writer anywhere. M3b's `certifications` was the first to arrive after that was written,
 * and it was one entry plus its repository, exactly as claimed.
 */
interface SyncedTable {
  readonly table: PushableTable;
  readonly pending: (db: Db, page: PushPage) => Promise<readonly object[]>;
  readonly clear: (db: Db, pushed: readonly PushedRow[]) => Promise<string[]>;
  readonly apply: (db: Db, rows: readonly Record<string, unknown>[]) => Promise<string[]>;
  readonly countPending: (db: Db) => Promise<number>;
  /**
   * **How this table answers §7.4's *start over*, and `null` is the answer for a community
   * one** — the repository's own tombstone sweep, or nothing at all.
   *
   * §7.4: *"Community rows are not included in either start-over or deletion: a site or centre
   * the diver contributed belongs to everyone who has dived it, and §5 has never allowed
   * hard-deleting one."* That exclusion is **required rather than optional** on this interface
   * on purpose, so a seventh synced table cannot join the protocol without somebody deciding
   * which of the two it is — §4.1's "derive, or tie at compile time", in the form
   * `schemaParity.test.ts` already uses for the server's own cascade/set-null classification.
   * Left optional, a personal table added later would silently survive a start over.
   *
   * **It is handed the act's own moment** (`LocalWriteStamp`, db/dirty.ts) rather than reading
   * a clock, so the whole sweep carries one instant — see `tombstonePersonalRows` below.
   */
  readonly tombstoneAll: ((db: Db, stamp: LocalWriteStamp) => Promise<string[]>) | null;
}

/**
 * Builds one entry, and holds **the only cast in this module**.
 *
 * The cast is the network boundary itself and cannot be removed by being more careful: what
 * comes back from an RPC is JSON, so a `readonly PulledDive[]` is a claim about a value this
 * process has never been able to check. Putting it here, once, keeps every repository's
 * signature honest — `applyPulledDives` really does take dives — and keeps the unchecked step
 * in the one place a reader is looking for it.
 *
 * It is also narrower than it looks. `fromWireRow` builds each object out of the table's own
 * columns and nothing else, so the one property that would be *dangerous* to inherit from a
 * server — `dirty` — is not merely absent from the type, it is absent from the value; and
 * `applyPulledRows` writes the flag itself in any case.
 */
function synced<Pending extends object, Pulled extends object>(spec: {
  readonly table: PushableTable;
  readonly pending: (db: Db, page: PushPage) => Promise<readonly Pending[]>;
  readonly clear: (db: Db, pushed: readonly PushedRow[]) => Promise<string[]>;
  readonly apply: (db: Db, rows: readonly Pulled[]) => Promise<string[]>;
  readonly countPending: (db: Db) => Promise<number>;
  readonly tombstoneAll: ((db: Db, stamp: LocalWriteStamp) => Promise<string[]>) | null;
}): SyncedTable {
  return {
    table: spec.table,
    pending: spec.pending,
    clear: spec.clear,
    apply: (db, rows) => spec.apply(db, rows as readonly Pulled[]),
    countPending: spec.countPending,
    tombstoneAll: spec.tombstoneAll,
  };
}

/**
 * The six tables §7.1 pushes and §7.2 pulls: "dives and any sites or centers
 * created offline", §6's certification wallet, the diver's gear (#58), the import spec's depth
 * profiles, plus the community catalogue coming the other way.
 *
 * **`certifications` joined in M3b**, when the device got a table to put one in. `push_changes`
 * has upserted it since M2a and `pull_changes` has returned it since M2b, so the gap was on
 * this side alone: `readChangeSet` ignores any table this list does not name, so a diver's
 * cards were quietly dropped on arrival and never went up.
 *
 * `profiles` is the one key both RPCs still return that nothing here stores — §6 keeps
 * `dives_before` in the local `settings` table instead, and there is no other profile field a
 * device reads. Ignoring it is the deliberate direction: a server that grows a table must not
 * break a device that has not grown it.
 */
export const SYNCED_TABLES: readonly SyncedTable[] = [
  synced({
    table: dives,
    pending: pendingDives,
    clear: clearDiveDirtyFlags,
    apply: applyPulledDives,
    countPending: countPendingDives,
    tombstoneAll: tombstoneAllDives,
  }),
  synced({
    table: certifications,
    pending: pendingCertifications,
    clear: clearCertificationDirtyFlags,
    apply: applyPulledCertifications,
    countPending: countPendingCertifications,
    tombstoneAll: tombstoneAllCertifications,
  }),
  // `gear_items` (#58) is private like a card: one diver's, pushed and pulled whole-row, and swept by
  // start over.
  synced({
    table: gearItems,
    pending: pendingGearItems,
    clear: clearGearItemDirtyFlags,
    apply: applyPulledGearItems,
    countPending: countPendingGearItems,
    tombstoneAll: tombstoneAllGearItems,
  }),
  // `place_versions` (#55) is private like gear: the diver's own values over a public place, pushed and
  // pulled whole-row, and swept by start over. The server alone adds to `waiting` (a save here only drops
  // the marks of the fields it changes, as the push would); a pull lays it down.
  synced({
    table: placeVersions,
    pending: pendingPlaceVersions,
    clear: clearPlaceVersionDirtyFlags,
    apply: applyPulledPlaceVersions,
    countPending: countPendingPlaceVersions,
    tombstoneAll: tombstoneAllPlaceVersions,
  }),
  // **The fifth table, and it needed no protocol change** — a series is one row keyed by its
  // dive's id, so §7's whole-row LWW carries it exactly as it carries a dive. It is also
  // *immutable*: nothing in the app edits a profile, so the only conflict LWW can meet is a
  // re-import of the same file, whose content is identical.
  synced({
    table: diveSamples,
    pending: pendingDiveSamples,
    clear: clearDiveSampleDirtyFlags,
    apply: applyPulledDiveSamples,
    countPending: countPendingDiveSamples,
    tombstoneAll: tombstoneAllDiveSamples,
  }),
  synced({
    table: diveSites,
    pending: pendingDiveSites,
    clear: clearDiveSiteDirtyFlags,
    apply: applyPulledDiveSites,
    countPending: countPendingDiveSites,
    // §7.4 and §5: a site the diver contributed belongs to everyone who has dived it, and
    // other divers' dives point at it. `delete_account` severs authorship on the server for
    // the same reason; start over does the same by leaving the row alone.
    tombstoneAll: null,
  }),
  synced({
    table: diveCenters,
    pending: pendingDiveCenters,
    clear: clearDiveCenterDirtyFlags,
    apply: applyPulledDiveCenters,
    countPending: countPendingDiveCenters,
    tombstoneAll: null,
  }),
];

/**
 * **The tables §7 pulls and never pushes** (#91): the curated region list, which the research
 * import and the admin write on the server and every phone reads. Read and applied with the
 * synced tables, in the same pull, through the same `fromWireRow`; absent from everything a push
 * builds, counts or clears — there is no flag on them for a push to look at, and `push_changes`
 * refuses the table outright. Kept apart from `SYNCED_TABLES` so that no loop over that list can
 * meet a table it would have to special-case.
 */
interface PulledOnlyTable {
  readonly table: SQLiteTable;
  readonly apply: (db: Db, rows: readonly Record<string, unknown>[]) => Promise<string[]>;
}

export const PULLED_ONLY_TABLES: readonly PulledOnlyTable[] = [
  // `fromWireRow` built each row out of the table's own columns, so this is a region in shape.
  { table: diveRegions, apply: (db, rows) => applyPulledRegions(db, rows as unknown as readonly DiveRegion[]) },
];

/** Every table a pull writes into: the pushed ones, then the pulled-only ones. */
const PULLED_TABLES: readonly PulledOnlyTable[] = [...SYNCED_TABLES, ...PULLED_ONLY_TABLES];

/**
 * The flag's property name, which is also the one column that must never appear in a payload.
 *
 * `push_changes` refuses an unrecognised key outright (`sync_reject_unknown_keys`), so sending
 * it would not be untidy, it would be the diver's entire sync failing on every attempt until
 * the build changed. Excluded from both directions from one constant.
 */
const DIRTY_KEY = 'dirty' satisfies keyof PushableTable;

/** The wire name of a table — `dives`, `dive_sites`, … — read off the schema rather than
 * written down again, so the key in a payload cannot drift from the table it came from. */
export function wireTableName(table: SQLiteTable): string {
  return getTableName(table);
}

/**
 * The columns a row travels as: every column the table has except the flag, keyed by its
 * **SQL** name, which is what both RPCs speak.
 *
 * Derived from the table rather than listed, for `applyPulledRows`' reason in M2b's words — "a
 * helper is only a single owner if its output cannot lose a column". A hand-written list is
 * one edit away from a column that is stored on the device, shown on screen, and silently
 * never sent; nothing about that fails a gate, and the diver finds out on their second phone.
 */
function wireColumns(table: SQLiteTable): readonly (readonly [string, string])[] {
  return Object.entries(getTableColumns(table))
    .filter(([property]) => property !== DIRTY_KEY)
    .map(([property, column]) => [property, column.name] as const);
}

/**
 * A local row as `push_changes` wants it.
 *
 * **The whole row goes up, minus the flag** — including the columns the server refuses to take
 * from a client (`status` and `merged_into` on the community tables, `created_by`, and the
 * `updated_at` it always overwrites). That is deliberate and it is the safe direction of a
 * choice with two silent failure modes. Sending a column the server ignores costs nothing:
 * `sync_reject_unknown_keys` accepts any real column name and `push_changes` simply does not
 * read those. Sending *too few* is data loss — and a client-side list of "what the server will
 * read" would be a second copy of a rule the SQL owns (§4.1), wrong the day the server starts
 * reading one more.
 *
 * **"The whole row" is whatever the table's `pending` read hands over**, and a column missing
 * from it is not sent as a null: it is `undefined` here, which the request body's JSON leaves
 * out, and since #91 the server keeps its own value for a key a push leaves out. That is why
 * `pendingDives` puts a dive's `status` back (#40) — the domain `Dive` has none, and without it
 * an edited legacy `'planned'` row would stay a plan on the server.
 */
export function toWireRow(table: PushableTable, row: object): Record<string, unknown> {
  const source = row as Record<string, unknown>;
  const payload: Record<string, unknown> = {};
  for (const [property, column] of wireColumns(table)) payload[column] = source[property];
  return payload;
}

/**
 * A row from either RPC's response, as the table's repository wants it.
 *
 * Three properties, each of which is a silent failure if it goes:
 *
 * · **Values are copied, never converted.** A timestamp arrives in the spelling `iso_z` chose
 *   and is written in that spelling; §7.2's comparison is between the two, so anything that
 *   re-rendered one of them would be deciding conflicts by the shape of a string rather than
 *   by the instant it names.
 * · **The flag is not a column that can arrive.** It is not in `wireColumns`, so a payload
 *   claiming `dirty: true` — a confused server, a hand-edited fixture — has nowhere to land.
 * · **A missing column throws rather than being written as absent.** Every RPC response is
 *   `to_jsonb(row)`, which emits every column including the nulls, so a key that is not there
 *   means the device is running a schema this server has never heard of. Silently leaving it
 *   out would insert a partial row or, worse, leave an existing column at whatever it was
 *   while the rest of the row moved on. Failing is loud, costs the diver their sync and not
 *   their logbook (§1), and is fixed by a migration.
 *
 * Keys the table has no column for are dropped, which is the *opposite* rule and is the
 * matching direction of the same asymmetry: a field this build cannot store is a feature it
 * does not have, and the server still holds it.
 */
export function fromWireRow(table: SQLiteTable, payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error(`${wireTableName(table)}: a row in the response is not an object`);
  }
  const source = payload as Record<string, unknown>;
  const row: Record<string, unknown> = {};
  for (const [property, column] of wireColumns(table)) {
    if (!(column in source)) {
      throw new Error(`${wireTableName(table)}: the response has no ${column} to store`);
    }
    row[property] = source[column];
  }
  return row;
}

/** The id of a row that came back, or a refusal: it is what a flag is cleared against and what
 * an upsert keys on, and neither has any meaning for a row that cannot say which one it is. */
function rowId(table: PushableTable, row: Record<string, unknown>): string {
  const id = row.id;
  if (typeof id !== 'string' || id === '') {
    throw new Error(`${wireTableName(table)}: a row in the response has no id`);
  }
  return id;
}

/**
 * The `changes` object both RPCs return, read into the tables this device actually has.
 *
 * Unknown table names are ignored rather than refused — see `SYNCED_TABLES`. A `changes` that
 * is not an object at all is refused, because that is not a newer server, it is a response
 * this client cannot act on, and acting on it as if it were empty would report a successful
 * sync that moved nothing.
 */
function readChangeSet(payload: unknown): Map<string, Record<string, unknown>[]> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('sync: the response carried no changes object');
  }
  const changes = payload as Record<string, unknown>;
  const byTable = new Map<string, Record<string, unknown>[]>();

  for (const synced of PULLED_TABLES) {
    const name = wireTableName(synced.table);
    const rows = changes[name];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new Error(`sync: ${name} in the response is not a list`);
    byTable.set(
      name,
      rows.map((row) => fromWireRow(synced.table, row)),
    );
  }

  return byTable;
}

/** The envelope of a response, before anything inside it has been believed. */
function readEnvelope(data: unknown, rpc: string): Record<string, unknown> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`${rpc}: the server answered with no object`);
  }
  return data as Record<string, unknown>;
}

/**
 * Calls one RPC and hands back its envelope, or throws.
 *
 * **The server's own error text is not in the message.** `cloud/auth.ts` states the rule and
 * the reason — nothing this app throws or renders is built out of what a server wrote, because
 * a validation error can echo the input that produced it and §9's Sentry will one day be
 * reading these. The original travels on `cause`, where a debugger can reach it and a message
 * string cannot.
 */
async function call(
  client: AccountClient,
  rpc: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await client.rpc(rpc, args);
  if (error !== null && error !== undefined) {
    throw new Error(`${rpc}: the server refused the call`, { cause: error });
  }
  return readEnvelope(data, rpc);
}

/**
 * What the server says of this diver (#54, #57): whether they are trusted and whether their sharing is
 * switched off — or `null` when it could not say, any failure at all, because the answer is a
 * convenience for a line of text and must never cost a sync cycle. **`suspended` absent or not a
 * boolean is false**: a server without *Applying #57* answers `trusted` alone.
 */
export async function fetchStanding(
  client: AccountClient,
): Promise<{ trusted: boolean; suspended: boolean } | null> {
  try {
    const envelope = await call(client, STANDING_RPC, {});
    if (typeof envelope.trusted !== 'boolean') return null;
    return { trusted: envelope.trusted, suspended: envelope.suspended === true };
  } catch {
    return null;
  }
}

/**
 * Writes a pull's canonical rows into the tables they belong to, and reports how many landed.
 *
 * **One writer per table for both directions**, which is what the RPCs' shared response shape was
 * built for (M2b: "the same shape both RPCs return, so the client has ONE writer for canonical rows
 * instead of one per direction"). A push's answer and a pull's answer are the same thing — the
 * server's copy of a row — and are written by the same upsert under the same flag rule (db/dirty.ts).
 * They differ in one rule only, and on purpose (#54): a push's answer is the server's row *after*
 * that push, so a row whose flag the push just cleared takes it whatever the clocks say
 * (`applyPushedRows`, in `pushPart`), where a pull's row must be the newer.
 *
 * The count is rows *written*, not rows delivered: `applyPulledRows` declines a row that is
 * older than the local copy or that this device still owes the server, and both of those are
 * ordinary, correct outcomes rather than failures.
 */
async function applyChanges(db: Db, changes: Map<string, Record<string, unknown>[]>): Promise<number> {
  let written = 0;
  for (const synced of PULLED_TABLES) {
    const rows = changes.get(wireTableName(synced.table));
    if (rows === undefined || rows.length === 0) continue;
    written += (await synced.apply(db, rows)).length;
  }
  return written;
}

/** What a cycle moved. Both halves are rows, not tables, and both can legitimately be 0. */
export interface SyncReport {
  /** Rows the server acknowledged taking — the ones whose flags were then cleared. */
  readonly pushed: number;
  /** Rows written locally out of the pull. */
  readonly pulled: number;
}

/**
 * §7.1: "rows flagged dirty go up in transactional `push_changes` calls… the server stamps
 * `updated_at` and returns canonical rows; the client clears its flags."
 *
 * Returns how many rows the server acknowledged. **Zero dirty rows means no call at all** —
 * there is nothing to be transactional about, and a device with a full logbook and nothing
 * pending should cost a diver on a boat no round trip.
 *
 * ── In parts, and each part finished before the next is sent (#114) ───────────────────────
 *
 * The push set goes up in parts no bigger than `PUSH_PART_BYTES` and `PUSH_PART_SITES`; an
 * ordinary sync is one part and one call. A part closes when the next row would take it past
 * either limit, and a row bigger than a whole part goes up alone, because a row cannot be split;
 * the push still moves on after it. Each part is its own transaction on the server, and is cleared
 * and applied here before the next one goes. So a part that fails stops the push and throws, while
 * what earlier parts stored stays stored and cleared, and the next sync sends only the rest.
 * Nothing on the server ties two rows of one push together — no foreign key runs between the
 * tables a push carries — so a part needs no particular neighbour.
 *
 * **Read a page at a time** (`PUSH_PAGE_ROWS`, `pendingPage`), table by table in `SYNCED_TABLES`'
 * order, and sent as soon as a part is full, so the phone has read no more of its push set than the
 * part it is filling and one page. (While a part is in the air its request and the server's answer
 * are held too, each about a part.) A row written while the push runs goes up in it if the reading
 * has not passed it yet, and in the next push if it has, or if the push is done with its table.
 *
 * **It gives way between two parts**, as a download gives way between two pages (#76,
 * `cloud/syncEngine.ts`): asked to stop, it stops after the part in hand, which is cleared and
 * applied, and the rows it had not sent keep their flags for the next push. A push in one call never
 * needed that; one in parts can take minutes on a weak signal, and the sign-out erase and the
 * deletion of an account must not wait for all of them.
 *
 * ── The order of the last three steps is the whole safety argument ────────────────────────
 *
 * *Read each row before it is sent, and remember its clock as it was read.* That value, not the
 * one the server sends back, is what `clearDirtyFlags` compares against: the server restamps
 * `updated_at`, so clearing against the canonical row would match nothing and no flag would
 * ever clear — every row re-pushed on every cycle, for ever, with nothing raised.
 *
 * *Clear only what came back.* A row the response does not mention was not stored, whatever
 * else happened, and its flag stays. Since #54 the SQL leaves one out on purpose: a place the
 * diver may not see (in practice a forged id) is neither stored nor answered. What it costs to
 * defend against is one `Set`, and what it costs not to is a dive that exists on one phone.
 *
 * *Then write the canonical rows.* After the clear, not before, and only over the rows it cleared
 * (`applyPushedRows`, #54): a dive edited while the push was in flight keeps both its flag and the
 * diver's edit, and every row the push cleared takes the server's copy whatever the clocks say — a
 * place held public as the server holds it, and every other row the server's clock, which is what
 * stops the next pull's overlap window from having anything to do.
 */
export async function pushPendingRows(
  db: Db,
  client: AccountClient,
  stop: StopDownload = NEVER_STOP,
): Promise<number> {
  let acknowledged = 0;
  let part: PushPart | null = null;
  let bytes = 0;
  let sites = 0;

  for (const synced of SYNCED_TABLES) {
    const name = wireTableName(synced.table);
    const site = synced.table === diveSites ? 1 : 0;
    let page: PushPage = { after: null, size: PUSH_PAGE_ROWS };
    for (;;) {
      const rows = await synced.pending(db, page);
      for (const row of rows) {
        const payload = toWireRow(synced.table, row);
        const id = rowId(synced.table, payload);
        const size = utf8Bytes(JSON.stringify(payload));
        if (part !== null && (bytes + size > PUSH_PART_BYTES || sites + site > PUSH_PART_SITES)) {
          acknowledged += await pushPart(db, client, part);
          part = null;
          if (stop()) return acknowledged;
        }
        if (part === null) {
          part = { changes: {}, sent: new Map() };
          bytes = 0;
          sites = 0;
        }
        (part.changes[name] ??= []).push(payload);
        const sent = part.sent.get(name) ?? [];
        sent.push({ id, updatedAt: pushedClock(synced.table, payload) });
        part.sent.set(name, sent);
        bytes += size;
        sites += site;
        page = { after: id, size: PUSH_PAGE_ROWS };
      }
      if (rows.length < PUSH_PAGE_ROWS) break;
    }
  }

  if (part !== null) acknowledged += await pushPart(db, client, part);
  return acknowledged;
}

/**
 * How many bytes `text` takes as UTF-8, the unit `PUSH_PART_BYTES` was measured in. Counted rather
 * than encoded, so sizing a part makes no copy of it. `JSON.stringify` escapes a lone surrogate, so a
 * high one here always starts a pair: one code point past the first 65,536, four bytes.
 */
function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit < 0x80) {
      bytes += 1;
    } else if (unit < 0x800) {
      bytes += 2;
    } else if (unit >= 0xd800 && unit < 0xdc00) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** One `push_changes` call's worth: the payload by table, and each row as it went up. */
interface PushPart {
  readonly changes: Record<string, Record<string, unknown>[]>;
  readonly sent: Map<string, PushedRow[]>;
}

/** Sends one part, clears the flags of what came back, and writes the canonical rows. Returns how
 * many rows the server acknowledged.
 *
 * The answer is written with `applyPushedRows` (#54), not as a pull's: a row whose flag this part just
 * cleared takes the server's copy whatever the clocks say, because the answer is the server's row
 * after this push. A place held public comes back unchanged and older than the edit that went up
 * (file 4 filed the edit as a suggestion), and the phone must show what the server holds. */
async function pushPart(db: Db, client: AccountClient, part: PushPart): Promise<number> {
  const envelope = await call(client, PUSH_RPC, { changes: part.changes });
  const canonical = readChangeSet(envelope.changes);

  let acknowledged = 0;
  const cleared = new Map<string, ReadonlySet<string>>();
  for (const synced of SYNCED_TABLES) {
    const name = wireTableName(synced.table);
    const wentUp = part.sent.get(name);
    if (wentUp === undefined) continue;
    const cameBack = new Set((canonical.get(name) ?? []).map((row) => rowId(synced.table, row)));
    const took = wentUp.filter((row) => cameBack.has(row.id));
    acknowledged += took.length;
    cleared.set(name, new Set(await synced.clear(db, took)));
  }

  for (const synced of SYNCED_TABLES) {
    const name = wireTableName(synced.table);
    const rows = canonical.get(name);
    if (rows === undefined || rows.length === 0) continue;
    await applyPushedRows(db, synced.table, rows, cleared.get(name) ?? new Set());
  }
  return acknowledged;
}

/**
 * The clock a row was pushed at, read off the payload that was actually sent.
 *
 * Taken from the payload rather than from the local row so that the value `clearDirtyFlags`
 * compares against is byte-for-byte the value that went up: one string, produced once. A row
 * whose `updated_at` is not a string cannot be pushed at all — the column is NOT NULL on both
 * sides (§6) and last-write-wins is keyed on it, so a row without one is a row that could
 * never win or lose a conflict.
 */
function pushedClock(table: PushableTable, row: Record<string, unknown>): string {
  const clock = row[table.updatedAt.name];
  if (typeof clock !== 'string' || clock === '') {
    throw new Error(`${wireTableName(table)}: a row waiting to go up has no ${table.updatedAt.name}`);
  }
  return clock;
}

/**
 * **Makes a merge reach the dives that pointed at the folded row** (§5) — the step this file
 * was missing, and the only thing a cycle does that §7 does not describe.
 *
 * `domain/merges.ts` decides where a merged row sends a dive, `db/catalogue.ts` reads the rows,
 * `db/dives.ts` writes the dives; this composes the three, which is exactly this module's job
 * (§4.1: it owns a *cycle*, and owns no row).
 *
 * ── Three properties, in the order they can go wrong ──────────────────────────────────────
 *
 * **It runs after the whole change set is applied, not inside it.** A pull can carry the merged
 * site *and* a newer copy of a dive that points at it, and `applyChanges` writes the dives
 * first (`SYNCED_TABLES`' order). Repointing before that would hand the server's copy the last
 * word and undo the repair silently, on the one cycle where it mattered most.
 *
 * **The rewrite deliberately makes the dive dirty, and that cannot fight the pull that caused
 * it.** §7.2's third rule (`applyPulledRows`, db/dirty.ts) refuses to write a pulled row over
 * one this device still owes — so the repaired dive is safe from the server's stale copy until
 * it has gone up, which is precisely the state M2g built that rule for. It cannot collide with
 * a push either: `syncNow` pushes first, and even a hypothetical rewrite landing mid-push would
 * keep its flag, because `clearDirtyFlags` clears only rows whose clock has not moved since.
 *
 * **It runs after every pull whose last answer came in one page** (#76, `pullPages`), not only the
 * one that delivered the merge. It is idempotent —
 * `repointDivesToSurvivors` writes only where a dive actually moves — so it costs a device that
 * has never seen a merge two indexed reads and nothing else, and it self-heals if the pull that
 * carried the merge was interrupted before it got here. A one-shot repair keyed on what arrived
 * would have exactly one chance to run and would fail silently for ever after.
 *
 * **It is not in `SyncReport`**, and that is a decision rather than an omission: the report says
 * what the *protocol* moved — rows up, rows down — and a repointed dive is this device's own new
 * write, which shows up where every other unsent write does, in §7.5's pending count.
 */
export async function followCatalogueMerges(db: Db): Promise<number> {
  const [sites, centers] = await Promise.all([
    diveSiteMergeTargets(db),
    diveCenterMergeTargets(db),
  ]);
  return (await repointDivesToSurvivors(db, { sites, centers })).length;
}

/**
 * Asked between two requests of a download, or two parts of a push (#114): should it stop here? The
 * engine says when (`cloud/syncEngine.ts`). What has arrived stays, what went up stays cleared, and
 * the next cycle carries on.
 */
export type StopDownload = () => boolean;

const NEVER_STOP: StopDownload = () => false;

/** Told each time a page of a download is on the device (#158): proof that the server answered. */
export type PageLanded = () => void;

const TELL_NOBODY: PageLanded = () => {};

/** One of the two pulls: what it calls, and where it keeps its own watermark and position. */
interface PagedPull {
  readonly rpc: string;
  readonly watermark: (db: Db) => Promise<string | null>;
  readonly recordWatermark: (db: Db, watermark: string) => Promise<void>;
  readonly position: (db: Db) => Promise<string | null>;
  readonly recordPosition: (db: Db, position: string) => Promise<void>;
  /** Forgets both, so that the next pull is a full one. */
  readonly forget: (db: Db) => Promise<void>;
  /** The rows of a page this pull may write. */
  readonly changes: (payload: unknown) => Map<string, Record<string, unknown>[]>;
  /** What has to be put right once an answer is in, and before the watermark moves. Run only when
   * the whole answer was one page (`pullPages`). */
  readonly repair: (db: Db) => Promise<void>;
}

/**
 * **Downloads page after page until the server says there are no more** (#76), for both pulls.
 * Returns how many rows were written locally.
 *
 * ── Where the next page starts is written down after every page ───────────────────────────
 *
 * `next` is the server's own word for it, stored unread (`db/syncState.ts`) **after** the page's
 * rows are down. If the signal goes or the app is closed, the next pull starts with that page
 * instead of the first. The other order would skip the page that was being written.
 *
 * ── The watermark is the first page's, and it is recorded after the last ──────────────────
 *
 * The server carries it from page to page. A row that changes while the pages come down is newer
 * than it, so the next pull brings the row — even when the rest of the download waited a week. A
 * download that never finishes moves no watermark, so nothing is ever taken as delivered that
 * was not.
 *
 * ── A download of more than one page asks again when it ends ──────────────────────────────
 *
 * Its watermark is from the moment it began, so what changed since then is still to come. Without a
 * second question the app would say it is up to date while that is missing. The second question
 * starts at the new watermark, and is normally one short page. It is asked once: rows of the last
 * minute come with every answer, so a big change a moment ago would make this go round and round.
 *
 * ── A repair needs an answer that came in one page ────────────────────────────────────────
 *
 * The dives are in the first page and the places in later ones, and hours can pass between two pages
 * (iOS pauses the app, the signal goes). So a merge can be newer than the dive beside it. Moving
 * that old dive would mark it as changed on this phone: the newer copy would then be refused, and
 * the old one would be sent back over it. One page is one moment, so after it the two match. When
 * the second question takes pages as well, or the download stops before it, a later pull does the
 * repair instead: it runs after every pull whose last answer came in one page, so it is late and
 * never lost.
 *
 * ── A stored position the server refuses starts the download over, from nothing ───────────
 *
 * That happens when it belongs to another account, or to a server whose positions look different.
 * The server says so with a class-22 code ("bad data"). The watermark beside it goes too: if the
 * position is another account's, so is the watermark, and starting from it would skip every older
 * dive of this one for ever. A full download is the price when it was not. Any other failure — no
 * signal, a timeout — says nothing about the position, so both stay for the retry. Only a position
 * read from storage is dropped this way, and only once, so a server that refuses everything cannot
 * make this go round for ever.
 */
async function pullPages(
  db: Db,
  client: AccountClient,
  pull: PagedPull,
  stop: StopDownload,
  landed: PageLanded,
): Promise<number> {
  let since = await pull.watermark(db);
  let after = await pull.position(db);
  let fromStorage = after !== null;
  let askedAgain = false;
  let written = 0;

  for (;;) {
    let envelope: Record<string, unknown>;
    try {
      envelope = await call(client, pull.rpc, {
        last_pulled_at: since,
        page_size: PULL_PAGE_SIZE,
        page_after: after,
      });
    } catch (error) {
      if (!fromStorage || !isBadData(error)) throw error;
      await pull.forget(db);
      since = null;
      after = null;
      fromStorage = false;
      continue;
    }
    fromStorage = false;

    const { next } = envelope;
    if (next !== null && typeof next !== 'string') {
      throw new Error(`${pull.rpc}: the server sent no next`);
    }
    if (next !== null && next === after) {
      throw new Error(`${pull.rpc}: the server sent the same page again`);
    }

    written += await applyChanges(db, pull.changes(envelope.changes));
    landed();

    if (next !== null) {
      await pull.recordPosition(db, next);
      if (stop()) return written;
      after = next;
      continue;
    }

    const inOnePage = after === null;
    if (inOnePage) await pull.repair(db);
    const watermark = envelope.last_pulled_at;
    if (typeof watermark !== 'string') {
      throw new Error(`${pull.rpc}: the server returned no watermark`);
    }
    await pull.recordWatermark(db, watermark);
    if (inOnePage || askedAgain || stop()) return written;
    askedAgain = true;
    since = watermark;
    after = null;
  }
}

/** Whether the server refused what it was sent as bad data — Postgres' class 22 (`call` puts the
 * server's own error on `cause`). */
function isBadData(error: unknown): boolean {
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  const code = typeof cause === 'object' && cause !== null ? (cause as { code?: unknown }).code : undefined;
  return typeof code === 'string' && /^22[0-9A-Z]{3}$/.test(code);
}

/**
 * §7.2: "`pull_changes(last_pulled_at)` returns the user's changed rows plus the compact
 * community catalogue. The client upserts by comparing `updated_at`; tombstoned rows are
 * removed locally."
 *
 * Returns how many rows were written locally. The pages, the position and the order things are
 * written down in are `pullPages`'; what follows is what this pull means.
 *
 * **The watermark is the server's word, stored unread** (§7.3, and `db/syncState.ts` owns what
 * that means). It is handed back exactly as it arrived: not parsed, not rounded, not replaced
 * by this phone's clock, and not "corrected" for the minute the server deliberately holds it
 * behind itself (M2b). A watermark this client invented is the one failure in the protocol
 * with no repair — rows older than it are skipped on every future pull, on that device, for
 * ever.
 *
 * **Rows are written before the watermark moves.** If applying them fails the watermark stays
 * where it was and the next pull asks for the same window again, which §7 makes free because
 * the upsert is idempotent. The other order trades a free repetition for a permanent hole.
 *
 * **A merge is followed in the same place** (`followCatalogueMerges`), and it is put before the
 * watermark for the paragraph above's reason rather than for one of its own: a failure there
 * costs a repetition rather than a hole. **What actually makes that safe is not the ordering**
 * — it is that the repair runs after every pull whose last answer came in one page and is
 * idempotent, so either order self-heals —
 * **but that no arrangement of rows can make it fail at all.** `resolveMergeTargets` is total
 * over any graph a server can send, cycles included, which is what stops a merge from being
 * able to stall a device's watermark for ever. That, and not the ordering, is the guarantee
 * worth defending, and §1 is why: a merge arriving mid-sync may not cost the diver their sync.
 *
 * **A tombstone is a row, and it is written like any other row.** §6 hard-deletes nothing: a
 * pulled `deleted_at` lands in the column, and `liveRows`/`pickable` — the filter every read
 * of every soft-deleted table already applies — is what removes it from the diver's logbook.
 * Deleting it outright would throw away the fact that it was deleted, which is the only thing
 * standing between a re-created row and the next device that has not heard yet.
 *
 * **A deleted dive's live profile is deleted in the same place** (#9,
 * `tombstoneSamplesOfDeletedDives`), and for the merge's reasons: after the whole change set,
 * because `SYNCED_TABLES` applies `dives` before `dive_samples`, and a sweep between them would
 * stamp its own tombstone over the one the same pull was about to deliver, leaving a redundant
 * push and a pending change after every ordinary remote delete; and after every pull whose last
 * answer came in one page, so a profile an interrupted pull or an older build left live is still
 * caught. Like the merge repair, what
 * it writes is this device's own and goes up with the next push.
 */
export async function pullChanges(
  db: Db,
  client: AccountClient,
  stop: StopDownload = NEVER_STOP,
  landed: PageLanded = TELL_NOBODY,
): Promise<number> {
  const pull: PagedPull = {
    rpc: PULL_RPC,
    watermark: getLastPulledAt,
    recordWatermark: recordPull,
    position: getPullPosition,
    recordPosition: recordPullPosition,
    forget: forgetPull,
    changes: readChangeSet,
    repair: async (on) => {
      await followCatalogueMerges(on);
      await tombstoneSamplesOfDeletedDives(on);
    },
  };
  return pullPages(db, client, pull, stop, landed);
}

/**
 * The tables a guest's download may write (#28): the community catalogue and its region list.
 * Nobody's rows — and nothing a guest's phone could hold of an account.
 */
const GUEST_CATALOGUE_TABLES: readonly string[] = [diveSites, diveCenters, diveRegions].map(wireTableName);

/**
 * **A guest's catalogue download (#28)** — `pullChanges` for a phone with no account.
 *
 * Since #28 a guest reads the community catalogue: their site picker, map and directories show the
 * community's places, online and — after one download — offline. `pull_catalogue` is the server's
 * half; this is the phone's, and it is `pullChanges` with four differences, each a rule:
 *
 *  · **Its own watermark, and its own position** (`db/syncState.ts`). If it moved the account's, a guest who signed in
 *    after a download would ask `pull_changes` for "everything since then", and every dive of the
 *    account older than that would be skipped on this device, for ever.
 *  · **The catalogue tables alone.** An answer that carried anything else — dives, a profile —
 *    is not something a guest download may write, so it is dropped before it is read: a guest's
 *    phone holds the community's rows and its own, and nothing of any account.
 *  · **It is nobody's** (#186, `guestClient`). An answer that comes back once somebody has signed in may
 *    hold places only they may see, so it is not written, and the download is over.
 *  · **No push**, because there is nobody to push as. A guest's own places stay dirty on the phone
 *    until the first sign-in sends them (§7.4).
 *
 * Everything else is `pullChanges`' and for its reasons: rows are written clean
 * (`applyPulledRows`, so they never go back up as this diver's), before the watermark moves; a
 * merge it delivers is followed (`followCatalogueMerges`) so a guest's dive at a merged site moves
 * to the survivor; and it throws on failure, keeping the pages that had arrived and the place it got to.
 */
export async function pullCatalogue(
  db: Db,
  client: AccountClient,
  stop: StopDownload = NEVER_STOP,
  landed: PageLanded = TELL_NOBODY,
): Promise<number> {
  const pull: PagedPull = {
    rpc: PULL_CATALOGUE_RPC,
    watermark: getGuestCatalogueWatermark,
    recordWatermark: recordGuestCataloguePull,
    position: getGuestCataloguePosition,
    recordPosition: recordGuestCataloguePosition,
    forget: forgetGuestCataloguePull,
    changes: (payload) => readChangeSet(catalogueOnly(payload)),
    repair: async (on) => {
      await followCatalogueMerges(on);
    },
  };
  return pullPages(db, client, pull, stop, landed);
}

/** A change set with everything but the catalogue's own tables left out. What is not a change set at
 * all is passed on as it is, for `readChangeSet` to refuse. */
function catalogueOnly(payload: unknown): unknown {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return payload;
  return Object.fromEntries(
    Object.entries(payload).filter(([table]) => GUEST_CATALOGUE_TABLES.includes(table)),
  );
}

/**
 * **The server's half of a start over (#194)**, when this device owes it: `start_over`, which
 * tombstones every personal row the account holds — the ones this device has, and the ones it never
 * had (a first download not finished, a dive another device sent since this one last synced). The
 * device's own sweep (`tombstonePersonalRows`) can only reach what is here. Returns whether it ran.
 *
 * **Before the push, always.** A start over made with no signal waits here, and the diver may log a
 * dive on this phone before a sync gets through. Pushed first, that dive would be in the account when
 * `start_over` ran, and deleted with the rest. So nothing goes up before the deletion has: a failure
 * throws, and the cycle ends with it, as a failed push ends it.
 *
 * Sent for the logbook's owner and no one else: the row names the account that started over, and the
 * client carries the cycle's account. The erase takes the row with everything else, so another
 * account's sign-in never finds one; this is the second lock on the same door.
 */
export async function sendOwedStartOver(db: Db, client: AccountClient): Promise<boolean> {
  const owed = await getStartOverOwed(db);
  if (owed === null) return false;
  if ((await getLogbookOwner(db))?.id !== owed) return false;
  await call(client, START_OVER_RPC, {});
  await forgetStartOverOwed(db);
  return true;
}

/**
 * One cycle: push, then pull (§7.1 before §7.2, and §4.1 makes this the one place that order
 * is decided).
 *
 * Push first because the two are not symmetrical. A push that goes second would send rows the
 * pull had just overwritten, and — worse — the pull would be comparing this device's unsent
 * edits against the server's copy of the state they were edited from, which is the conflict
 * `applyPulledRows`' third rule exists to refuse. Pushing first empties the dirty set, so the
 * pull that follows is comparing settled rows against settled rows.
 *
 * Throws on the first failure and does not swallow it: §1 makes a sync failure something the
 * logbook survives, not something the app pretends did not happen. A failed push leaves the flags
 * of every part it did not get through (#114) and never reaches the pull; a failed pull never moves the watermark forward, and leaves
 * the place it got to for the next one (`pullPages`).
 *
 * **Every request is the account's the cycle was claimed for** (#186, `cloud/accountClient.ts`). If the
 * session changes on the way, the next request throws and nothing after it goes up or comes down. The
 * two steps that forgive a failed call, the reports and the standing, change nothing then: the pull
 * that follows them throws.
 *
 * Asked to stop once the push is done, or when the push gave way between two parts, the cycle does not
 * start the pull: what waits is exclusive work, and what comes right after the erase must not be a
 * pull (`cloud/syncEngine.ts`).
 */
export async function syncNow(
  db: Db,
  client: AccountClient,
  stop: StopDownload = NEVER_STOP,
  landed: PageLanded = TELL_NOBODY,
): Promise<SyncReport> {
  // Before the push, and a failure ends the cycle there (#194): see `sendOwedStartOver`.
  await sendOwedStartOver(db, client);
  const pushed = await pushPendingRows(db, client, stop);
  if (stop()) return { pushed, pulled: 0 };
  // After the push, so a place it just made public takes a suggestion at once, and before the pull. A
  // retryable failure throws here: the cycle fails as a failed push does and the back-off retries (#54).
  await sendQueuedSuggestions(db, client);
  // Never throws, and never counted as owed: a report is not part of the logbook (#57).
  await sendQueuedReports(db, client);
  // After the push so a place the diver just sent is judged by the standing they hold now;
  // a failed call keeps the last answer rather than failing the cycle.
  const standing = await fetchStanding(client);
  if (standing !== null) {
    await setTrusted(db, standing.trusted);
    await setSuspended(db, standing.suspended);
  }
  const pulled = await pullChanges(db, client, stop, landed);
  return { pushed, pulled };
}

/**
 * How many rows across the whole device the server has not acknowledged.
 *
 * **The gate on §7.4's wipe** (`cloud/localLogbook.ts`), and the reason it is a question asked
 * of the database rather than a number a push handed back: sign-out promises the logbook comes
 * back on the next sign-in, which is true of a pushed row and false of a dirty one, and the
 * erase must be able to check that for itself. A push that threw, a push that half-succeeded,
 * a device that has been at sea for a month and a build with no backend configured at all all
 * answer the same way here — with the rows.
 *
 * Summed across every table in `SYNCED_TABLES` on purpose: a per-table check would let a
 * diver's dives be erased because their *certifications* were the thing that had not gone up. It is
 * the list rather than a count for the same reason — a table added to the protocol and left
 * out of this sum would be rows the wipe never noticed were still owed.
 */
export async function countUnsyncedRows(db: Db): Promise<number> {
  let pending = 0;
  for (const synced of SYNCED_TABLES) pending += await synced.countPending(db);
  // A suggestion waiting to be sent is owed too (#54); it is not a synced table, so the list misses it.
  pending += await countQueuedSuggestions(db);
  // So is a start over the server has not run (#194): one change, whatever it will delete there.
  return pending + ((await getStartOverOwed(db)) === null ? 0 : 1);
}

/**
 * **§7.4's *start over*, written down: a tombstone on every row of this device that is the
 * diver's own, and none on any row that is the community's.**
 *
 * §7.4 decides the mechanism and this is the half of it that happens on the device: *"Start
 * over must go through tombstones, not a server-side purge… A hard delete on the server leaves
 * a second device holding rows it believes are unsynced — and its next push puts the whole
 * logbook back."* Getting these up is the ordinary push; the ordering that makes the pair safe
 * is `cloud/localLogbook.ts`'s.
 *
 * **The exclusion is the reason this lives here rather than in the seam that calls it.** It has
 * to be taken from the same list a cycle pushes and counts, or "which tables does start over
 * touch" becomes a second copy of "which tables does the protocol carry" — §4.1's defining
 * defect, on the one operation in the app that deletes a diver's whole logbook. `tombstoneAll`
 * is a required field on `SyncedTable` precisely so the two cannot come apart: a table added to
 * the protocol has to say which kind it is before it compiles.
 *
 * **One act, one moment: the stamp is taken here, once, and handed to every table.** M3j read
 * the clock inside each sweep instead, which is one read per *table* against a docblock
 * promising one per *act* — so the tombstones of a single tap could carry instants a
 * millisecond apart. Nothing downstream can currently see the difference (`deleted_at` is only
 * ever tested for null, `updated_at` is compared per row and §7.1 has the server restamp it on
 * push anyway), which is precisely why it had to be closed here rather than left: the promise
 * was already written down, the test already asserted it, and a defect that no reader can
 * observe is one no reader can report.
 *
 * **And it is not a clock of this module's own** — the sibling case in `sync.test.ts` bars
 * `new Date` from this file and still should. That rule is about the *protocol's* two
 * timestamps, `updated_at` and `last_pulled_at`, both of which are the server's; this is a
 * local write's stamp, produced by `db/dirty.ts`, which is the one owner of local write stamps
 * and the only thing in the app that reads a clock for a row. Taking it here says which act
 * the deletion belongs to, which is a fact only this function knows.
 *
 * It is also the one announcement (§7.5's debounced trigger, made by `stampLocalWrite`): one
 * tap, one stamp, one "this device wrote something" — where three sweeps meant three.
 *
 * Returns how many rows it tombstoned, which is what it did rather than what it intended.
 */
export async function tombstonePersonalRows(db: Db): Promise<number> {
  const stamp = stampLocalWrite();
  let tombstoned = 0;
  for (const synced of SYNCED_TABLES) {
    if (synced.tombstoneAll === null) continue;
    tombstoned += (await synced.tombstoneAll(db, stamp)).length;
  }
  return tombstoned;
}
