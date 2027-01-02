import { and, eq, inArray, isNotNull, isNull, ne, or, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

import { newId } from '../domain/ids';
import { resolveMergeTargets, type MergeRow } from '../domain/merges';
import { overlayCenter, overlayPlaces, overlaySite } from '../domain/ownVersion';
import type { PlaceKind } from '../domain/placePicker';
import {
  ACTIVE_CATALOGUE_STATUS,
  PENDING_CATALOGUE_STATUS,
  PRIVATE_CATALOGUE_STATUS,
  type CatalogueStatus,
  type DiveCenter,
  type DiveSite,
  type OwnVersion,
} from '../domain/types';
import {
  applyPulledRows,
  clearDirtyFlags,
  countPendingRows,
  pendingPage,
  stampLocalWrite,
  type PushPage,
  type PushableTable,
  type PushedRow,
} from './dirty';
import { integerColumns, withStoredIntegers } from './integers';
import { getOwnVersion, listOwnVersions } from './placeVersions';
import { diveCenters, diveSites } from './schema';
import { liveRows } from './tombstone';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';
import { readAll } from './readAll';

/**
 * The device's copy of the community catalogue — every read and every write of `dive_sites`
 * and `dive_centers`, the way `db/dives.ts` owns a dive and `db/certifications.ts` a card
 * (§4.1).
 *
 * **Why the device has a copy at all.** §5: "the compact site/center catalogue syncs to every
 * device … so autocomplete works fully offline", and §2.3: typing a site searches your own
 * history and then "the on-device copy of the community catalogue — both instant and fully
 * offline". `pull_changes` has returned that catalogue since M2b and there was nowhere to put
 * it; §6's "Local only" line still says the device keeps `settings` and `sync_state` and
 * nothing else, which is the gap M2d closes in code and reports for the plan.
 *
 * ── Two writers, and the difference between them is structural ────────────────────────────
 *
 * A row here arrives one of two ways, and they carry opposite answers to "does this have to
 * go up?": a site created on the boat is this device's and is **dirty**, a row that came down
 * in a pull is the server's and is **clean**. Pushing a pulled row back is not harmless — it
 * asks the server to restamp `updated_at` on a row nothing changed, and under §7's whole-row
 * last-write-wins that is a device that did nothing winning against one that did.
 *
 * So the two are separate functions taking **different types**, rather than one function with
 * a `dirty` argument: `createDiveSite` takes the handful of facts §2.3 collects and cannot be
 * told a flag, and `applyPulledDiveSites` takes a whole server row *whose type has no flag at
 * all* (`PulledSite` below). Neither caller can pick the wrong one by passing the wrong
 * boolean, because neither caller passes a boolean.
 *
 * ── What a read offers ────────────────────────────────────────────────────────────────────
 *
 * Every read here applies `pickable`: live (`db/tombstone.ts`) **and** `status` `active`, or since
 * #54 the diver's own `pending` or `private` (the server sends those to their creator alone).
 * That is the local half of the line M2c drew on the server — "a pull delivers tombstoned,
 * merged and hidden rows because the device has to be told about them; a search offers
 * something to pick" — and offering a merged duplicate would re-create the duplicate an admin
 * just merged away. A dive that points at a site the catalogue no longer offers still reads
 * correctly, because §6 stores a `site_name` snapshot beside every `site_id` for exactly this.
 *
 * **`mergeTargets` is the one exception, and it is the other half of the same sentence** (M2r).
 * The device is *told* about a merged row so that something can act on it; `pickable` hides
 * exactly the rows that question is about, so that read deliberately does not apply it. It
 * offers nothing to a diver — its answer is where a dive's `site_id` has to move to.
 *
 * ── The place as the diver sees it, and as it is held (#55) ───────────────────────────────
 *
 * A diver can keep their own version of a public place (`db/placeVersions.ts`), and **every read
 * of a place for the diver reads it**: `getDiveSite`, `getDiveCenter`, `listDiveSites` and
 * `listDiveCenters` read the diver's versions once per call and lay them over their rows
 * (`domain/ownVersion.ts`), as the live hooks over the builders below do in a memo. So the picker,
 * the directories, the duplicate check and a new dive's name snapshot read the diver's version
 * without a change of their own.
 *
 * **The overlay is for reading, never writing.** What reads the place *as held*: the push
 * (`pending…`, which must never send a diver's version as the place's own edit), the pull, merge
 * targets, the query builders (`…RowsQuery` / `…RowQuery`, which the hooks overlay), and
 * `listHeldDiveSites` / `listHeldDiveCenters` — the export's own catalogue rows, whose versions go
 * beside them. `db/placeReads.test.ts` holds those names out of everything that draws a place.
 */

/** A catalogue table: pushable (id, clock, flag) plus the two columns a read filters on and the
 * one §5's merge points with. */
type CatalogueTable = PushableTable & {
  readonly status: SQLiteColumn;
  readonly deletedAt: SQLiteColumn;
  readonly mergedInto: SQLiteColumn;
};

const OFFERED_STATUSES: CatalogueStatus[] = [ACTIVE_CATALOGUE_STATUS, PENDING_CATALOGUE_STATUS, PRIVATE_CATALOGUE_STATUS];

/**
 * What a read may offer a diver: not tombstoned, and `active` — or one of the diver's own
 * places that is not public yet (#54): `pending` (shared, waiting for review) and `private`
 * (kept to themselves). The server only ever sends a diver their own such rows, and the phone
 * keeps the push's answer, so a `pending` or `private` row here is always this diver's; `merged`
 * and `hidden` stay out for the reason above.
 *
 * Built rather than written twice, and it **throws rather than returning `undefined`** for a
 * reason worth stating: Drizzle's `and()` is `SQL | undefined`, and `.where(undefined)` is not
 * a narrower query but *no filter at all* — every tombstoned and merged row in the table,
 * silently, in both readers at once. The condition below cannot be undefined (both operands
 * are), so the throw is unreachable; what it buys is that it cannot become reachable quietly.
 */
function pickable(table: CatalogueTable): SQL {
  const condition = and(liveRows(table), inArray(table.status, OFFERED_STATUSES));
  if (condition === undefined) throw new Error('pickable: empty condition');
  return condition;
}

/**
 * The bookkeeping half of a row this device creates: a client-generated UUIDv7 (§6, so
 * offline creation never needs re-mapping), the clock, and the dirty flag — the last two from
 * one `stampLocalWrite` so they cannot come apart, exactly as `createDive` takes them.
 */
function newLocalRow() {
  const stamp = stampLocalWrite();
  return { id: newId(), createdAt: stamp.updatedAt, ...stamp, deletedAt: null };
}

/**
 * Columns a device never authors, stripped at runtime as well as excluded at the type level —
 * the same belt-and-braces `db/dives.ts` applies to `IMMUTABLE_FIELDS`, and here it is a
 * mirror of what the server itself refuses:
 *
 *   · `status` / `mergedInto`  §5 gives the merge queue to the admin in Studio, and
 *                              `push_changes` refuses both from a client outright. A device
 *                              that could write them would hold an opinion the server would
 *                              never accept — the row would push, be silently ignored on
 *                              those two columns, and read back different from what was sent.
 *   · `createdBy`              the server sets it from `auth.uid()`; the payload's is never
 *                              read (M2b). A locally invented one is fiction.
 *   · `regionId` / `research` / `notice`
 *                              #91: research and the admin write them, and `push_changes`
 *                              leaves them alone, as it leaves `status`.
 *   · `source`                #93: the import writes where a place came from, `push_changes` leaves it alone.
 *   · `pictures`              #267: the server renders a site's pictures, `push_changes` leaves them alone.
 *   · `siteIds`               #196: the server renders the sites a centre goes to, `push_changes` leaves them alone.
 *   · `rejectedAt` / `rejectionNote`
 *                              #54: an admin's rejection and the words given with it. The server
 *                              writes them and `push_changes` never stores them; it reads the pushed
 *                              `rejected_at` only as the rejection this phone has seen.
 *   · id / the stamps / dirty  as everywhere else: consequences of a write, never its subject.
 */
const SERVER_AUTHORED = [
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'dirty',
  'status',
  'mergedInto',
  'createdBy',
  'regionId',
  'research',
  'notice',
  'source',
  'pictures',
  'siteIds',
  'rejectedAt',
  'rejectionNote',
] as const;
type ServerAuthored = (typeof SERVER_AUTHORED)[number];

function withoutServerAuthored<T extends object>(input: T): Omit<T, ServerAuthored> {
  const safe = { ...input } as Record<string, unknown>;
  for (const field of SERVER_AUTHORED) delete safe[field];
  return safe as Omit<T, ServerAuthored>;
}

/**
 * What a diver may ask of a place they make: share it (it is then `pending`, or `active` once the
 * server says so) or keep it to themselves. The wish is all a phone ever writes into `status`.
 */
export type PlaceSharing = 'pending' | 'private';

/**
 * What §2.3 collects when a diver adds a site from the boat: "creating a new site asks only
 * for a name; country is inferred, and a GPS pin can be set from the map or *use my
 * location*".
 *
 * `name` is required **here** while the column stays nullable, and the two are not in
 * conflict: the column mirrors Postgres, where it is nullable so that §7's one-transaction
 * push can never reject a diver's whole sync over one row (§1) — and nothing in this app has
 * any business creating a site nobody can see the name of.
 */
export type NewDiveSiteInput = Partial<Omit<DiveSite, ServerAuthored | 'name'>> & { name: string };
export type NewDiveCenterInput = Partial<Omit<DiveCenter, ServerAuthored | 'name'>> & { name: string };

/**
 * Each table's INTEGER columns, derived (db/integers.ts) — on a site #31's `wreck_sunk_year`.
 * A create rounds them as `db/dives.ts` does a dive's, because `push_changes` casts them to
 * `integer` and a fractional one would fail the diver's whole push (§10, §7).
 */
const SITE_INTEGER_COLUMNS = integerColumns(diveSites);
const CENTER_INTEGER_COLUMNS = integerColumns(diveCenters);

/**
 * A row as `pull_changes` hands it over: everything the table has **except the flag**, which
 * is not the server's to have an opinion about. The type is the guarantee — a pulled row
 * cannot arrive dirty because there is nowhere in it to say so.
 */
export type PulledSite = Omit<DiveSite, 'dirty'>;
export type PulledCenter = Omit<DiveCenter, 'dirty'>;

/**
 * Type-level proof that each row and its domain type describe the same shape — `Mutual` in
 * `db/dives.ts`, twice more. If either stops compiling, `schema.ts` and `domain/types.ts`
 * have drifted; fix the drift rather than loosening the assertion.
 */
type Assert<T extends true> = T;
export type MutualDiveSite = Assert<
  (typeof diveSites.$inferSelect extends DiveSite ? true : false) extends true
    ? (DiveSite extends typeof diveSites.$inferSelect ? true : false)
    : false
>;
export type MutualDiveCenter = Assert<
  (typeof diveCenters.$inferSelect extends DiveCenter ? true : false) extends true
    ? (DiveCenter extends typeof diveCenters.$inferSelect ? true : false)
    : false
>;

// ──────────────────────────────────────────────────────────────────────────────────────
// Reads
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The site read, filtered by `pickable` and deliberately unsorted — the shape
 * `diveRowsQuery` and `certificationRowsQuery` take, and for the same reason: `listDiveSites`
 * awaits it and a `useLiveQuery` caller needs the builder. Ordering belongs to
 * `domain/suggest.ts`, which decides what autocomplete offers and in what order (§4.1).
 *
 * **The rows as held**: a caller that shows them lays the diver's versions over them, as
 * `listDiveSites` and `useDiveSites` do (#55).
 */
export function diveSiteRowsQuery(db: Db) {
  return db.select().from(diveSites).where(pickable(diveSites));
}

export function diveCenterRowsQuery(db: Db) {
  return db.select().from(diveCenters).where(pickable(diveCenters));
}

/** The diver's versions by place id, read once — what a one-shot read lays over its rows (#55). */
async function ownVersionsById(db: Db): Promise<ReadonlyMap<string, OwnVersion>> {
  return new Map((await listOwnVersions(db)).map((version) => [version.id, version] as const));
}

/** Every site that may be offered, as the diver sees it: their version laid over each (#55). */
export async function listDiveSites(db: Db): Promise<DiveSite[]> {
  const [rows, versions] = await Promise.all([readAll(diveSiteRowsQuery(db)), ownVersionsById(db)]);
  return overlayPlaces('site', rows, versions);
}

export async function listDiveCenters(db: Db): Promise<DiveCenter[]> {
  const [rows, versions] = await Promise.all([readAll(diveCenterRowsQuery(db)), ownVersionsById(db)]);
  return overlayPlaces('center', rows, versions);
}

/**
 * Every site that may be offered, **as held** — no version laid over it (#55). For the export's own
 * catalogue rows and anything else that must not overlay; never for what a diver is shown
 * (`db/placeReads.test.ts`).
 */
export async function listHeldDiveSites(db: Db): Promise<DiveSite[]> {
  return readAll(diveSiteRowsQuery(db));
}

/** `listHeldDiveSites` for centres. */
export async function listHeldDiveCenters(db: Db): Promise<DiveCenter[]> {
  return readAll(diveCenterRowsQuery(db));
}

/** One site by id, under the same `pickable` filter as the list — `getDiveSite` awaits it and
 * `useDiveSite` subscribes to it, so the two cannot read one row two ways (and both lay the
 * diver's version over it, #55). */
export function diveSiteRowQuery(db: Db, id: string) {
  return db
    .select()
    .from(diveSites)
    .where(and(eq(diveSites.id, id), pickable(diveSites)))
    .limit(1);
}

/** One site by id as the diver sees it — their version laid over it (#55); `null` if it may not be offered. */
export async function getDiveSite(db: Db, id: string): Promise<DiveSite | null> {
  const [rows, version] = await Promise.all([diveSiteRowQuery(db, id), getOwnVersion(db, id)]);
  const row = rows.at(0);
  return row === undefined ? null : overlaySite(row, version);
}

/** One centre by id, under the same `pickable` filter as the list — `getDiveCenter` awaits it and
 * `useDiveCenter` subscribes to it (#36), so the two cannot read one row two ways (and both lay
 * the diver's version over it, #55). */
export function diveCenterRowQuery(db: Db, id: string) {
  return db
    .select()
    .from(diveCenters)
    .where(and(eq(diveCenters.id, id), pickable(diveCenters)))
    .limit(1);
}

/** One centre by id as the diver sees it (#55). */
export async function getDiveCenter(db: Db, id: string): Promise<DiveCenter | null> {
  const [rows, version] = await Promise.all([diveCenterRowQuery(db, id), getOwnVersion(db, id)]);
  const row = rows.at(0);
  return row === undefined ? null : overlayCenter(row, version);
}

/**
 * **Where every merged row in this table sends a dive** — the read half of §5's merge, and the
 * one read here that deliberately does *not* apply `pickable`.
 *
 * That is the point of it: `pickable` hides exactly the rows this question is about. A merged
 * row is not something to offer a diver, it is something to *follow*, and until M2r nothing
 * followed one (`domain/merges.ts` has the whole of what was silently broken).
 *
 * `resolveMergeTargets` owns the rule — which statuses are followed, how far a chain runs, and
 * what a circular one answers. The `where` below is a **narrowing, not a rule**: a row with no
 * `merged_into` cannot contribute an edge, so this is the same answer as reading the whole
 * catalogue and a great deal less of it on a device holding thousands of sites. Every status
 * that carries a pointer reaches the resolver, `hidden` included, because refusing that one
 * here would move the decision into a `where` clause and out of the module that is tested for
 * it.
 *
 * Tombstones are not filtered either, for the same reason `pendingRows` does not filter them:
 * the fact that A was merged into B does not stop being true because somebody later deleted A,
 * and the dives at A still belong with the dives at B.
 */
async function mergeTargets(db: Db, table: CatalogueTable): Promise<ReadonlyMap<string, string>> {
  const rows = await db
    .select({ id: table.id, status: table.status, mergedInto: table.mergedInto })
    .from(table)
    .where(isNotNull(table.mergedInto));
  return resolveMergeTargets(rows as MergeRow[]);
}

export async function diveSiteMergeTargets(db: Db): Promise<ReadonlyMap<string, string>> {
  return mergeTargets(db, diveSites);
}

/**
 * The same question for centres, and it is not a courtesy: §5 merges "a site or center" in one
 * breath, M2a put `merged_into` on `dive_centers` for exactly that reason ("a `status` that can
 * read `merged` with nowhere to point is a state with no repair"), and a dive carries
 * `center_id` beside `site_id`. A merged centre breaks `tripKeyOf` (domain/trips.ts) the same
 * silent way a merged site breaks the Map — one trip becomes two, and nothing says so.
 */
export async function diveCenterMergeTargets(db: Db): Promise<ReadonlyMap<string, string>> {
  return mergeTargets(db, diveCenters);
}

// ──────────────────────────────────────────────────────────────────────────────────────
// The first writer: a site or centre created on this device
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Adds a site the diver created — §5's "any signed-in user can add a site or center", and the
 * offline half of it, which is the whole reason the id is generated here rather than by the
 * server (§6).
 *
 * The row is **dirty**: it exists nowhere else, and until it goes up it is on one phone.
 */
export async function createDiveSite(db: Db, input: NewDiveSiteInput, sharing: PlaceSharing): Promise<DiveSite> {
  const rows = await db
    .insert(diveSites)
    .values({ ...withStoredIntegers(SITE_INTEGER_COLUMNS, withoutServerAuthored(input)), ...newLocalRow(), status: sharing })
    .returning();
  const created = rows.at(0);
  if (created === undefined) throw new Error('createDiveSite: insert returned no row');
  return created;
}

/** `createDiveSite` for a centre — §5 covers "a site or center" in one sentence. */
export async function createDiveCenter(db: Db, input: NewDiveCenterInput, sharing: PlaceSharing): Promise<DiveCenter> {
  const rows = await db
    .insert(diveCenters)
    .values({ ...withStoredIntegers(CENTER_INTEGER_COLUMNS, withoutServerAuthored(input)), ...newLocalRow(), status: sharing })
    .returning();
  const created = rows.at(0);
  if (created === undefined) throw new Error('createDiveCenter: insert returned no row');
  return created;
}

/**
 * The rows an Edit may write (#54): the diver's `pending` or `private` place, or their `active` one
 * still owed to the server (`dirty`, from a build ≤ 16). Never a pulled `active` row, which is clean.
 */
function editable(table: typeof diveSites | typeof diveCenters): SQL | undefined {
  return or(
    inArray(table.status, [PENDING_CATALOGUE_STATUS, PRIVATE_CATALOGUE_STATUS]),
    and(eq(table.status, ACTIVE_CATALOGUE_STATUS), eq(table.dirty, true)),
  );
}

/**
 * Saves the diver's edit of a place they made (#54, *Edit*): the fields given replace the row's,
 * through `stampLocalWrite` so the row is dirty and the clock moves. A tombstoned or missing row is refused, and so is one that is no longer the diver's to edit (`active`: a pull made it public while a save was out — a public place takes suggestions only, and the status could be demoted); whose place it is
 * (`createdBy` against the signed-in diver) is for the screens to check. `sharing` is the diver's
 * wish when the edit changes it, `null` when the edit leaves it alone — the status then stays as
 * it is, because the server's decision (`active`, `pending`) is not the phone's to restate.
 *
 * One `active` row is still the diver's: a **dirty** one, which a build ≤ 16 wrote for a place its
 * guest made and which has not gone up yet (`editable`). A pulled row is clean, so the refusal above
 * still holds; with `sharing` null it stays `active`, which the server reads as a share, as that
 * build promised.
 */
export async function updateDiveSite(db: Db, id: string, input: NewDiveSiteInput, sharing: PlaceSharing | null): Promise<DiveSite> {
  const rows = await db
    .update(diveSites)
    .set({
      ...withStoredIntegers(SITE_INTEGER_COLUMNS, withoutServerAuthored(input)),
      ...stampLocalWrite(),
      ...(sharing === null ? {} : { status: sharing }),
    })
    .where(and(eq(diveSites.id, id), liveRows(diveSites), editable(diveSites)))
    .returning();
  const updated = rows.at(0);
  if (updated === undefined) throw new Error('updateDiveSite: no such site');
  return updated;
}

/** `updateDiveSite` for a centre. */
export async function updateDiveCenter(
  db: Db,
  id: string,
  input: NewDiveCenterInput,
  sharing: PlaceSharing | null,
): Promise<DiveCenter> {
  const rows = await db
    .update(diveCenters)
    .set({
      ...withStoredIntegers(CENTER_INTEGER_COLUMNS, withoutServerAuthored(input)),
      ...stampLocalWrite(),
      ...(sharing === null ? {} : { status: sharing }),
    })
    .where(and(eq(diveCenters.id, id), liveRows(diveCenters), editable(diveCenters)))
    .returning();
  const updated = rows.at(0);
  if (updated === undefined) throw new Error('updateDiveCenter: no such centre');
  return updated;
}

/**
 * Changes only whom a place is shared with — *Share* on a private place, *Leave review* on a
 * pending one. The status written is the wish; the push's answer replaces it with the decision.
 */
export async function setPlaceSharing(db: Db, kind: PlaceKind, id: string, sharing: PlaceSharing): Promise<void> {
  const table = kind === 'site' ? diveSites : diveCenters;
  // The repository owns the state guards: sharing only moves between `pending` and `private` on a
  // live row. An `active` place is published and not the phone's to demote, and a tombstone is not
  // to be revived into a push. Whose place it is (`createdBy` against the signed-in diver) is the
  // screens' to check, not this layer's.
  const rows = await db
    .update(table)
    .set({ status: sharing, ...stampLocalWrite() })
    .where(and(eq(table.id, id), liveRows(table), inArray(table.status, [PENDING_CATALOGUE_STATUS, PRIVATE_CATALOGUE_STATUS])))
    .returning({ id: table.id });
  if (rows.length === 0) throw new Error(`setPlaceSharing: no live pending or private ${kind} ${id}`);
}

/**
 * *Share all* (#126): the same wish for several places at once, sites and centres together.
 *
 * **Only a place its diver keeps to themselves is moved**, whatever the caller names: one that a sync settled
 * while the confirmation was open stays as it came down, and so does one the admin turned down, which goes
 * back to review only through its own *Edit* (§5). Nothing of that is an error. One write a table under one
 * stamp, since it is one act (`stampLocalWrite`); should the second fail, what it held is still *only yours*
 * and can be shared again.
 */
export async function sharePlaces(db: Db, places: readonly { kind: PlaceKind; id: string }[]): Promise<void> {
  if (places.length === 0) return;
  const stamp = stampLocalWrite();
  for (const kind of ['site', 'center'] as const) {
    const ids = places.filter((place) => place.kind === kind).map((place) => place.id);
    if (ids.length === 0) continue;
    const table = kind === 'site' ? diveSites : diveCenters;
    await db
      .update(table)
      .set({ status: PENDING_CATALOGUE_STATUS, ...stamp })
      .where(and(inArray(table.id, ids), liveRows(table), eq(table.status, PRIVATE_CATALOGUE_STATUS), isNull(table.rejectedAt)));
  }
}

// ──────────────────────────────────────────────────────────────────────────────────────
// The second writer: rows that came down in a pull
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Writes rows the server sent, **clean**, and only where they may safely replace what is here
 * — `applyPulledRows` (db/dirty.ts) is the rule and carries the three reasons. It lived here
 * until M2g, and moved when `dives` and `certifications` turned out to need exactly it.
 */
export async function applyPulledDiveSites(db: Db, rows: readonly PulledSite[]): Promise<string[]> {
  return applyPulledRows(db, diveSites, rows);
}

export async function applyPulledDiveCenters(db: Db, rows: readonly PulledCenter[]): Promise<string[]> {
  return applyPulledRows(db, diveCenters, rows);
}

// ──────────────────────────────────────────────────────────────────────────────────────
// The push set
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The sites this device created and has not sent yet (§7.1: "any sites or centers created
 * offline"). Tombstoned rows are not excluded, for the reason `pendingRows` (db/dirty.ts)
 * gives — though nothing on a device tombstones a community row, since §5 gives deletion to
 * nobody at all. One page at a time (`pendingPage`, #114). **The rows as held, never with the
 * diver's version laid over them** (#55): a version goes up as itself, and sent here it would be
 * an edit of the place for everyone.
 */
export async function pendingDiveSites(db: Db, page: PushPage): Promise<DiveSite[]> {
  return pendingPage(db, diveSites, page);
}

/** The centres this device created and has not sent yet — `pendingDiveSites`' counterpart. */
export async function pendingDiveCenters(db: Db, page: PushPage): Promise<DiveCenter[]> {
  return pendingPage(db, diveCenters, page);
}

/** Clears the flag on sites that have gone up — see `clearDirtyFlags` (db/dirty.ts). */
export async function clearDiveSiteDirtyFlags(db: Db, pushed: readonly PushedRow[]): Promise<string[]> {
  return clearDirtyFlags(db, diveSites, pushed);
}

export async function clearDiveCenterDirtyFlags(db: Db, pushed: readonly PushedRow[]): Promise<string[]> {
  return clearDirtyFlags(db, diveCenters, pushed);
}

/** How many sites this device still owes the server — `countPendingRows` (db/dirty.ts). */
export async function countPendingDiveSites(db: Db): Promise<number> {
  return countPendingRows(db, diveSites);
}

export async function countPendingDiveCenters(db: Db): Promise<number> {
  return countPendingRows(db, diveCenters);
}

// ──────────────────────────────────────────────────────────────────────────────────────
// What an account arriving and an account leaving do to this table (§7.4)
// ──────────────────────────────────────────────────────────────────────────────────────
//
// **An account arriving does nothing here: §7.4's adoption does not visit this table** (#28), and
// that is a rule, not an omission — which is why it has no function to sit on.
//
// Adoption flags a guest's rows for the first push. Here the guest's own rows are already exactly
// the dirty ones: a place created on the phone is written dirty (`createDiveSite`), and nothing
// clears that flag but a push, which needs an account. Every *clean* row came from the server — a
// guest's catalogue download, a live search, a *Did you mean* answer — and is somebody else's.
// Flagging it would push the whole community catalogue as this diver's creation, and `push_changes`
// refuses an update to a place somebody else created; being one transaction, it would refuse the
// diver's every sync after that. Until #28 there were no clean rows on a guest's phone, so
// `flagAllRows` over the table was harmless; since a guest reads the catalogue, it is the bug.
//
// An account leaving is the erase below.

/**
 * §7.4's sign-out erase, for the catalogue — and the least obvious of the four tables it
 * names, so the reason is worth repeating here rather than only in DESIGN.md.
 *
 * The catalogue tables go too, every row, and since #28 for one reason: **a signed-out phone keeps
 * nothing that came from the account** (the owner's call, 2026-12-01). Keeping the community's rows
 * would save one download, but since #54 the account's rows include the diver's own places in
 * review, which nobody else may see — and a rule with an exception list is the one that fails. The
 * next guest cycle downloads the catalogue again from scratch (both watermarks go with
 * `sync_state`, `db/syncState.ts`). Before #28 the erase also guarded adoption, which flagged
 * every row here; adoption no longer visits this table (above).
 *
 * A hard `delete`, not a tombstone: §6's `deleted_at` exists so a deletion can *propagate*,
 * and nothing about this device forgetting the community catalogue is news for the server. A
 * tombstone here would be this device asking the server to delete everybody's sites.
 *
 * **`EVERY_ROW` is not decoration** — `db/wipe.ts` has the whole of it: without a WHERE, this
 * statement is SQLite's truncate optimisation, which deletes the rows without telling anything
 * on screen that it did.
 */
export function wipeDiveSites(db: Db): void {
  db.delete(diveSites).where(EVERY_ROW).run();
}

/** The same erase for centres, and the same `EVERY_ROW` for the same reason (db/wipe.ts). */
export function wipeDiveCenters(db: Db): void {
  db.delete(diveCenters).where(EVERY_ROW).run();
}

/**
 * The places not everybody has: made or changed here and not sent, or not public. It is the part of the
 * catalogue that may not outlive the logbook, so the erase takes it in the logbook's own transaction
 * (#214, `cloud/claim.ts`) and the two wipes above take what is left.
 *
 * **By `status`, not by `createdBy` alone.** The creator is the server's to name, so a place whose push went
 * through and whose answer this phone failed to write has neither a flag nor a creator, and it may be
 * private (review of PR #215). It keeps the `pending` or `private` it was made with, but builds before #54
 * made every place `active`: hence the last condition, a place nobody is named for, neither a diver nor an
 * import (`source`). A few public ones go with it, which costs nothing: those whose creator deleted the
 * account, and those the admin made in Studio. Every other public place is left to the wipes above, so
 * this stays small however many there are.
 */
export function wipeUnsharedPlaces(db: Db): void {
  for (const table of [diveSites, diveCenters]) {
    const nobodyNamed = and(isNull(table.createdBy), isNull(table.source));
    db.delete(table).where(or(eq(table.dirty, true), ne(table.status, ACTIVE_CATALOGUE_STATUS), nobodyNamed)).run();
  }
}
