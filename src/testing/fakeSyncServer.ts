import type { SupabaseClient } from '@supabase/supabase-js';

import type { AccountClient } from '../cloud/accountClient';
import { reviewStatusOf } from '../domain/reviewStatus';
import { placeFieldKey, sameValue } from '../domain/suggestion';
import { PULL_ONLY_TABLES, readMigrationFile, readMigrations } from './migrationSql';

/**
 * **A fake `push_changes`/`pull_changes`, because there is no real one anybody here can reach.**
 *
 * Nobody working in this repository has credentials for the owner's Supabase project, none
 * will be added (`supabase/README.md`), and **no round trip has ever been performed from this
 * tree**. So the client half of DESIGN.md §7 is exercised against this, and what that proves is
 * exactly and only: *the client behaves correctly against a server that behaves the way
 * `supabase/migrations/20260902090300_sync_rpcs.sql` says it does.* Whether Postgres agrees is
 * still unknown to everyone.
 *
 * Shared from `src/testing/` (§4.1) rather than written per test file, for that directory's
 * stated reason — a fake that is wrong in one copy and right in four others is worse than no
 * fake, and both `cloud/sync.test.ts` and `cloud/localLogbook.test.ts` drive one.
 *
 * ── What it models, and why each of these and not others ──────────────────────────────────
 *
 * Only the behaviours the client's correctness actually turns on, each named in the SQL:
 *
 * · **The ISO-Z spelling.** `public.iso_z` renders `YYYY-MM-DDTHH:MM:SS.mmmZ`, which is
 *   `Date.prototype.toISOString()` — so this uses `toISOString()`. §7.2's comparison is a
 *   string comparison and the whole protocol rests on both sides spelling an instant alike.
 * · **`updated_at` is the server's, always.** Every push restamps it. That is the single most
 *   important thing to model, because it is what makes a naive client clear no flag at all —
 *   and what lets the server's echo of a row outrank an edit made on the phone after the push
 *   went out.
 * · **`created_at` is preserved and never regenerated** (§2.5, §6): the payload's on first
 *   insert, untouchable afterwards.
 * · **The owner columns are the server's.** `user_id` / `created_by` come from `auth.uid()`
 *   and the payload's are never read, which is why the device has no such column at all.
 * · **`merged_into` is refused from a client** (§5's merge queue is the admin's), and so are #91's
 *   `region_id`, `research` and `notice` (research's and the admin's) and #54's review columns.
 * · **A place's pushed `status` is a wish** (#54): `reviewStatusOf` decides what is stored, as file
 *   10's trigger does, from the held row, the position and whether the caller is in `trusted`.
 * · **A place that has never been public is its creator's** (#54). Both pulls leave out a place
 *   whose `approved_at` is null unless the caller created it, and a guest's download every such
 *   place, as file 3's SELECT policies do. `seed` makes a place public (stamps `approved_at`)
 *   unless the row says otherwise, so a test seeding the community catalogue sees it.
 * · **A diver's own rows are theirs** (#115): dives, certifications, gear items and profiles reach
 *   only the account that pushed them, as file 3's SELECT policies have them, and a push that
 *   carries another account's row is refused whole with `42501`, as RLS refuses it.
 * · **A push never writes a place it may not change** (#54), as file 4 sorts its rows: one the
 *   caller may not see is left out of the store and the answer; one held (approved, or any status
 *   but `pending`/`private`) files the suggestible fields the push changes as a `late edit` (not
 *   for a tombstone, and never a cleared position) and comes back in the answer as the server
 *   holds it.
 * · **The watermark is deliberately a minute early** (§7.3, M2b), and `server_time` is the
 *   un-shifted clock beside it.
 * · **Tombstones travel as rows.** Nothing filters `deleted_at`.
 * · **A push is laid over the row the server holds** (#91): a key it carries replaces the held
 *   value, an explicit null included, and a key it leaves out keeps the held one. The request
 *   body is JSON, so `call` sends its arguments through JSON first: a key the client holds as
 *   `undefined` is a key left out, as it is on the wire.
 * · **Every column is rendered, including the nulls**, because `to_jsonb(row)` does — but a place's
 *   two approval stamps, which `sync_site` keeps on the server (#54): it stores them, and no row it
 *   answers with carries them (`onWire`).
 * · **A column the schema defaults to `'[]'::jsonb` starts as `[]`, not null** (#31): a row
 *   written without one — by an admin, or before the column existed — holds the default.
 * · **A pull answers in pages** (#76) when it is asked for one: `page_size` rows across all tables,
 *   table by table in `SERVER_TABLES`' order and each by `(updated_at, id)`, with `next` saying where
 *   to go on. A position carries the first page's watermark and, for `pull_changes`, whose download
 *   it is; one that is not its own answers `22023`, as the SQL does.
 * · **`profiles` comes back too**, empty, because the real `pull_changes` returns six keys
 *   and the device has tables for five of them.
 *
 * It also does not model `coalesce(incoming.status, 'logged')` for an explicit null `status`,
 * because this build never sends one.
 *
 * What it does not model: RLS beyond that one rule in its pulls and the sorting of its pushes (it
 * never raises the UPDATE policy's 42501), transactions, the unknown-key refusal, PostGIS. Those
 * are the server's own correctness and are checked by reading the SQL
 * (`src/db/syncRpcParity.test.ts`) and by running it (`supabase/tests/review.sql`).
 *
 * ── Where its column lists come from, and why not from `src/db/schema.ts` ─────────────────
 *
 * From the **Postgres migrations**, parsed. That is the point of it: the client's own wire
 * mapping is derived from the Drizzle schema, so a fake that took its keys from the same place
 * would agree with the client by construction and could not catch the mapping losing a column.
 * Two sources, or the check is a mirror.
 */

/** The one difference between a Postgres row and what `public.sync_site` puts on the wire.
 * §6: SQLite has no point type, so the server's `location` travels as the pair. */
const LOCATION_COLUMN = 'location';
const COORDINATE_COLUMNS = ['latitude', 'longitude'] as const;

/** Tables whose point is decomposed on the wire — the two the community catalogue is made of. */
const GEOGRAPHIC_TABLES = new Set(['dive_sites', 'dive_centers']);

/** Columns the server sets from `auth.uid()` and never reads from a payload (M2b). */
const OWNER_COLUMNS: Record<string, string> = {
  dives: 'user_id',
  certifications: 'user_id',
  gear_items: 'user_id',
  place_versions: 'user_id',
  dive_samples: 'user_id',
  dive_sites: 'created_by',
  dive_centers: 'created_by',
};

/** #54's four review columns, on both place tables: the review functions write them, a push never does. */
const REVIEW_COLUMNS = ['approved_at', 'approved_via', 'rejected_at', 'rejection_note'] as const;

/**
 * Columns the server writes and `push_changes` never takes from a device, **by table**: §5's
 * `merged_into` on the two community tables, #91's research columns on a site, and #54's review
 * columns on both. A new row gets the column default (null), as in the SQL. A place's `status` is
 * not here since #54: the push carries it as a wish and `REVIEWED_TABLES` decides it.
 */
const SERVER_OWNED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  dive_sites: ['merged_into', 'region_id', 'research', 'notice', ...REVIEW_COLUMNS],
  dive_centers: ['merged_into', ...REVIEW_COLUMNS],
};

/** The tables whose pushed `status` file 10's trigger reads as a wish (#54). A dive's `status` is
 * the device's, laid over the held row like any other key (#40). */
const REVIEWED_TABLES = new Set(['dive_sites', 'dive_centers']);

/** The statuses of a place that has never been public (#54): in review, or kept to its creator. */
const NEVER_PUBLIC = new Set(['pending', 'private']);

/** The tables `pull_changes` returns, in its order: the seven `push_changes` also takes, and #91's region
 * list. A diver's place versions come after the places (#55), so a place lands before the version read
 * over it. */
export const SERVER_TABLES = [
  'dives',
  'certifications',
  'gear_items',
  'dive_samples',
  'profiles',
  'dive_sites',
  'dive_centers',
  'place_versions',
  'dive_regions',
] as const;

/** Pulled and never pushed (#91): `push_changes` refuses these as an unknown table, as the SQL does.
 * The parity checks' own list, so the fake cannot disagree with them (`sync.test.ts` ties both to the
 * phone's `PULLED_ONLY_TABLES`). */
const PULL_ONLY: readonly string[] = Object.keys(PULL_ONLY_TABLES);

export type ServerTable = (typeof SERVER_TABLES)[number];

/** What `pull_catalogue` returns (#28): the community catalogue and its region list, nobody's rows. */
const CATALOGUE_TABLES: readonly ServerTable[] = ['dive_sites', 'dive_centers', 'dive_regions'];

const schema = readMigrations();

/** The tables whose key is `(owner, id)` rather than `id` (#55): a version's `id` is the PLACE's, so two divers
 * may hold one each. The fake stores such a row under the pair; every other table under its id alone. */
const OWNER_KEYED = new Set(['place_versions']);

function storeKey(table: string, owner: unknown, id: unknown): string {
  return OWNER_KEYED.has(table) ? `${String(owner)}\u0000${String(id)}` : String(id);
}

/**
 * What `public.sync_site` takes off a place besides its point (#54): read out of file 4, so the fake
 * holds no copy of the list — `approved_at` and `approved_via`, which stay on the server.
 */
function keptOnServer(): readonly string[] {
  const body = readMigrationFile('20260902090300_sync_rpcs.sql');
  const site = body.slice(body.indexOf('create or replace function public.sync_site('));
  const list = /public\.sync_row\(row_json\) - array\[([^\]]*)\]/.exec(site)?.[1];
  if (list === undefined) throw new Error('fakeSyncServer: no list of columns sync_site takes off');
  return [...list.matchAll(/'([a-z_]+)'/g)].map((match) => match[1] as string).filter((column) => column !== LOCATION_COLUMN);
}

const KEPT_ON_SERVER = keptOnServer();

/** The tables `public.start_over` tombstones (#194), read out of file 4 as `keptOnServer` reads its list,
 * so the fake holds no copy of it. */
function sweptByStartOver(): readonly ServerTable[] {
  const body = readMigrationFile('20260902090300_sync_rpcs.sql');
  const from = body.indexOf('create or replace function public.start_over(');
  const fn = body.slice(from, body.indexOf('return jsonb_build_object(', from));
  const tables = [...fn.matchAll(/update public\.([a-z_]+) set/g)].map((match) => match[1] as ServerTable);
  if (from < 0 || tables.length === 0) throw new Error('fakeSyncServer: no tables start_over tombstones');
  return tables;
}

const SWEPT_BY_START_OVER = sweptByStartOver();

/**
 * The columns the fake **stores** for a row of this table: the Postgres migrations' list, with a
 * place's point as the pair (the one documented substitution above).
 *
 * Throws on a table it cannot find rather than returning an empty list: a silently empty column
 * set would make every row in this fake `{}` and every assertion built on one vacuous.
 */
function storedColumnsOf(table: string): string[] {
  const found = schema.tables.filter((candidate) => candidate.name === table);
  const last = found.at(-1);
  if (last === undefined) throw new Error(`fakeSyncServer: no table ${table} in the migrations`);
  const columns = last.columns.map((column) => column.name);
  if (columns.length < 5) throw new Error(`fakeSyncServer: ${table} parsed as ${columns.length} columns`);
  if (!GEOGRAPHIC_TABLES.has(table)) return columns;
  return [...columns.filter((column) => column !== LOCATION_COLUMN), ...COORDINATE_COLUMNS];
}

/** The columns a row of this table carries **on the wire**: what is stored, less what `sync_site`
 * keeps on the server for a place (#54). */
export function wireColumnsOf(table: string): string[] {
  const stored = storedColumnsOf(table);
  return GEOGRAPHIC_TABLES.has(table) ? stored.filter((column) => !KEPT_ON_SERVER.includes(column)) : stored;
}

/** A stored row as an answer carries it: a copy, without a place's approval stamps (#54). */
function onWire(table: string, row: WireRow): WireRow {
  const copy = { ...row };
  if (GEOGRAPHIC_TABLES.has(table)) for (const column of KEPT_ON_SERVER) delete copy[column];
  return copy;
}

export interface RpcResult {
  readonly data: unknown;
  readonly error: unknown;
}

export interface RpcCall {
  readonly rpc: string;
  readonly args: Record<string, unknown>;
}

/** The account an `Authorization` header names: `fakeSession`'s token says whose it is. */
function uidOf(authorization: string): string {
  const uid = /^Bearer token-\d+-of-(.+)$/.exec(authorization)?.[1];
  if (uid === undefined) throw new Error(`fakeSyncServer: not a token of this fake's: ${authorization}`);
  return uid;
}

/**
 * A request as `.rpc()` hands it back: nothing is sent until it is awaited, and a header may be put on
 * it before that (#186). `send` gets the `Authorization` header, or null when the request set none —
 * supabase-js then reads the session for a token, at the moment it sends.
 */
export function fakeRequest(send: (authorization: string | null) => Promise<RpcResult>) {
  let authorization: string | null = null;
  const request = {
    setHeader: (name: string, value: string) => {
      if (name === 'Authorization') authorization = value;
      return request;
    },
    then: <Answered, Refused>(
      answered?: ((result: RpcResult) => Answered | PromiseLike<Answered>) | null,
      refused?: ((reason: unknown) => Refused | PromiseLike<Refused>) | null,
    ) => send(authorization).then(answered, refused),
  };
  return request;
}

/** A row as it travels: every column of the table, nulls included. */
export type WireRow = Record<string, unknown>;

/** The two allow-lists `suggestible_fields` answers (#54), read out of file 6 so the fake has no copy. */
function suggestibleFields(kind: 'site' | 'centre'): readonly string[] {
  const body = readMigrationFile('20260902090500_catalogue_rpcs.sql');
  const list = new RegExp(`p_kind = '${kind}' then\\s*return array\\[([^\\]]*)\\]`).exec(body)?.[1];
  if (list === undefined) throw new Error(`fakeSyncServer: no suggestible_fields list for ${kind}`);
  return [...list.matchAll(/'([a-z_]+)'/g)].map((match) => match[1] as string);
}

/** A suggestion as the server files it (#54): `site_edits` and `center_edits` in one shape. */
export interface FiledEdit {
  readonly id: string;
  readonly target: string;
  readonly suggested_by: string;
  readonly fields: Record<string, unknown>;
  readonly note: string | null;
  readonly origin: string | null;
  readonly status: 'open';
}

export class FakeSyncServer {
  /** Every call made to it, in order — what a test asserts a client did rather than inferred. */
  readonly calls: RpcCall[] = [];

  /** Set to make the next call fail the way PostgREST does: `{ data: null, error }`. */
  refusal: { readonly message: string; readonly code?: string } | null = null;

  private readonly stored = new Map<string, Map<string, WireRow>>();
  /** `site_details`' documents, by site id (#91) — what file 9's `dive_site_details` renders,
   *  answered as put, so a `field_sources` key (#93) comes back too. */
  private readonly details = new Map<string, unknown>();
  /** Suggestions filed by `suggest_site_edit` / `suggest_center_edit`, by the phone's id, and by the
   * push as late edits, by a number of the fake's own (#54). */
  private readonly filed = { site: new Map<string, FiledEdit>(), center: new Map<string, FiledEdit>() };
  private lateEdits = 0;
  private clock: number;
  /** Whose session the caller holds — a test signs somebody else in by setting it. */
  uid = '11111111-1111-7111-8111-111111111111';
  /** The address that session reports (#115) — the account screen names a kept logbook by it. */
  email: string | null = 'diver@example.com';
  /** How many times that session was renewed: a new token for the same account (#186). */
  renewals = 0;
  /** How many times a client ended its session on this phone (#115). */
  signOuts = 0;

  /** The divers `is_trusted` says yes for (#54) — whatever the count or the admin's word made them. */
  readonly trusted = new Set<string>();

  /**
   * `startAt` is the server's clock, and it is a knob because **§7's outcome genuinely depends
   * on whose clock is ahead** and a test should be able to say which case it is in. The default
   * is a fixed instant in the past, which is the useful one: a watermark taken from it cannot
   * be confused with one this machine's `Date.now()` produced.
   */
  constructor(options: { readonly startAt?: string } = {}) {
    this.clock = Date.parse(options.startAt ?? '2026-09-02T09:00:00.000Z');
    if (Number.isNaN(this.clock)) throw new Error(`fakeSyncServer: unreadable startAt`);
  }

  /** Moves the server's clock on, so a later stamp really is later. Milliseconds. */
  tick(ms = 1000): void {
    this.clock += ms;
  }

  /** The stamp the next write would carry, in the client's own spelling. */
  now(): string {
    return new Date(this.clock).toISOString();
  }

  /** Puts a row on the server without a push — the other device, or an older sync. A place is
   * public, approved now, unless the row says otherwise: an `approved_at` of its own, or a status
   * a place that has never been public is in (#54). */
  seed(table: ServerTable, row: WireRow): WireRow {
    const full = this.blank(table);
    for (const [key, value] of Object.entries(row)) full[key] = value;
    full.updated_at ??= this.now();
    full.created_at ??= this.now();
    if (REVIEWED_TABLES.has(table) && !NEVER_PUBLIC.has(String(full.status))) full.approved_at ??= this.now();
    // A diver's own row is somebody's (#115): the caller's, unless the seed says whose. A version is
    // stored by whose and which place (#55); every other row by its id.
    if (OWNER_COLUMNS[table] === 'user_id') full.user_id ??= this.uid;
    this.table(table).set(storeKey(table, full.user_id, full.id), full);
    return full;
  }

  /** Puts a researched-detail document on the server, as the research import would (#91). */
  putSiteDetails(siteId: string, document: unknown): void {
    this.details.set(siteId, document);
  }

  /** What the server holds, for an assertion about what a push actually stored. */
  rows(table: ServerTable): WireRow[] {
    return [...this.table(table).values()];
  }

  /** The suggestions filed so far, oldest first — what a test asserts a send actually filed (#54). */
  edits(kind: 'site' | 'center'): FiledEdit[] {
    return [...this.filed[kind].values()];
  }

  row(table: ServerTable, id: string): WireRow | undefined {
    return this.table(table).get(storeKey(table, this.uid, id));
  }

  /** The RPC surface, shaped like `supabase-js`'s `.rpc()` answer. `args` defaults to `{}`
   * because that is what the client sends for a function that takes none — `delete_account`
   * is called as `rpc('delete_account')` and PostgREST receives an empty body.
   *
   * **`args` goes through JSON first, as the request body does** (#40's final review). A key the
   * client holds as `undefined` is not sent at all, so the server's overlay keeps the value it
   * holds for it (#91, `push`); taken as it was handed over, the fake stored `undefined` there —
   * what neither the SQL before #91 (a null) nor after it (the held value) would. */
  async call(rpc: string, sent: Record<string, unknown> = {}): Promise<RpcResult> {
    return this.answer(rpc, sent);
  }

  /**
   * The same call with a token of its own (#186): it is answered for the account the token names,
   * whoever is signed in by then, as `auth.uid()` reads it. Nothing in `answer` waits, so the
   * session's own `uid` is back before anyone can look.
   */
  async callAs(authorization: string, rpc: string, sent: Record<string, unknown> = {}): Promise<RpcResult> {
    const signedIn = this.uid;
    this.uid = uidOf(authorization);
    try {
      return this.answer(rpc, sent);
    } finally {
      this.uid = signedIn;
    }
  }

  /** The same call with nobody signed in: file 3's policies for `anon` read the catalogue (#54). Only
   * `pull_catalogue` is a guest's to ask, so it is the only one that differs. */
  async callAsGuest(rpc: string, sent: Record<string, unknown> = {}): Promise<RpcResult> {
    return this.answer(rpc, sent, null);
  }

  private answer(rpc: string, sent: Record<string, unknown>, reader: string | null = this.uid): RpcResult {
    const args = JSON.parse(JSON.stringify(sent)) as Record<string, unknown>;
    this.calls.push({ rpc, args });
    if (this.refusal !== null) {
      const error = this.refusal;
      this.refusal = null;
      return { data: null, error };
    }
    this.tick();
    if (rpc === 'push_changes') {
      const refused = Object.keys((args.changes ?? {}) as object).filter((table) => PULL_ONLY.includes(table));
      if (refused.length > 0) {
        return { data: null, error: { message: `push_changes: unknown table ${refused.join(', ')}`, code: '42P01' } };
      }
      const foreign = this.foreignOwnRow(args.changes);
      if (foreign !== null) {
        return { data: null, error: { message: `new row violates row-level security policy for table "${foreign}"`, code: '42501' } };
      }
      return { data: this.push(args.changes), error: null };
    }
    if (rpc === 'pull_changes') return this.pull(args, SERVER_TABLES, this.uid, this.uid);
    // #28: a guest's download — the catalogue tables alone, under the same watermark rule. The real
    // function asks for no session, so neither does this, and a position of its belongs to nobody. It
    // runs as its caller, though, so somebody signed in gets the places only they may see too (#186).
    if (rpc === 'pull_catalogue') return this.pull(args, CATALOGUE_TABLES, null, reader);
    if (rpc === 'delete_account') return this.deleteAccount(args);
    if (rpc === 'start_over') return this.startOver(args);
    // #91: one site's document, or null — to a guest as to a diver, as the real one is granted.
    if (rpc === 'site_details') return { data: this.details.get(String(args.p_site_id)) ?? null, error: null };
    // #54: the caller's standing, and nothing else.
    if (rpc === 'my_standing') return { data: { trusted: this.trusted.has(this.uid) }, error: null };
    if (rpc === 'suggest_site_edit') return this.suggest('site', args);
    if (rpc === 'suggest_center_edit') return this.suggest('center', args);
    return { data: null, error: { message: `no function ${rpc}`, code: '42883' } };
  }

  /** `suggest_site_edit` and `suggest_center_edit` (#54): the same rules and errors, in the same
   * order. Idempotent by the phone's id; a merged place files on its survivor, one hop. */
  private suggest(kind: 'site' | 'center', args: Record<string, unknown>): RpcResult {
    const name = kind === 'site' ? 'suggest_site_edit' : 'suggest_center_edit';
    const refuse = (code: string, message: string): RpcResult => ({ data: null, error: { code, message: `${name}: ${message}` } });
    if (this.noAccount) return refuse('28000', 'no authenticated user');
    const fields = (args.p_fields ?? {}) as unknown;
    if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
      return refuse('22023', 'fields must be a JSON object');
    }
    const record = fields as Record<string, unknown>;
    if (record.latitude === null || record.longitude === null) {
      return refuse('22023', 'a suggestion cannot remove a position');
    }
    const note = typeof args.p_note === 'string' && args.p_note.trim() !== '' ? args.p_note.trim() : null;
    if (Object.keys(record).length === 0 && note === null) return refuse('22023', 'a suggestion needs a field or a note');
    const allowed = suggestibleFields(kind === 'site' ? 'site' : 'centre');
    const unknown = Object.keys(record).filter((key) => !allowed.includes(key)).sort();
    if (unknown.length > 0) return refuse('42703', `${unknown.join(', ')} is not a fact a suggestion may propose`);

    const table = kind === 'site' ? 'dive_sites' : 'dive_centers';
    const asked = String(args[kind === 'site' ? 'p_site_id' : 'p_center_id']);
    const held = this.row(table, asked);
    // A place only its creator may see is as good as absent to everyone else.
    const seen = (row: WireRow | undefined): WireRow | undefined =>
      row !== undefined && (row.approved_at != null || row.created_by === this.uid) ? row : undefined;
    const first = seen(held);
    const target = first?.status === 'merged' && first.merged_into != null ? seen(this.row(table, String(first.merged_into))) : first;
    if (
      target === undefined ||
      target.approved_at == null ||
      target.status !== 'active' ||
      target.deleted_at != null
    ) {
      return refuse('23503', `no active ${kind === 'site' ? 'site' : 'centre'} ${asked}`);
    }

    const id = String(args.p_id);
    if (!this.filed[kind].has(id)) {
      this.markVersionWaiting(String(target.id), record, id);
      this.filed[kind].set(id, {
        id,
        target: String(target.id),
        suggested_by: this.uid,
        fields: record,
        note,
        origin: null,
        status: 'open',
      });
    }
    return { data: { id }, error: null };
  }

  private table(name: string): Map<string, WireRow> {
    let rows = this.stored.get(name);
    if (rows === undefined) {
      rows = new Map();
      this.stored.set(name, rows);
    }
    return rows;
  }

  private blank(table: string): WireRow {
    const row: WireRow = {};
    const defined = new Map(
      (schema.tables.filter((candidate) => candidate.name === table).at(-1)?.columns ?? []).map(
        (column) => [column.name, column.definition] as const,
      ),
    );
    for (const column of storedColumnsOf(table)) {
      const definition = defined.get(column) ?? '';
      // A set's `'[]'`, and a text default such as `status`' `'active'` — which a new row now gets
      // from here rather than from the payload, as it does from the column default in Postgres.
      row[column] = definition.includes("default '[]'::jsonb")
        ? []
        : definition.includes("default '{}'")
          ? {}
          : /\bdefault false\b/.test(definition)
            ? false
            : /\bdefault true\b/.test(definition)
              ? true
              : (/\bdefault '([^']*)'(?:\s|$)/.exec(definition)?.[1] ?? null);
    }
    return row;
  }

  /** Another account's own row in a push, by table, or null (#115): file 3's UPDATE policy on the four
   * personal tables refuses it, and file 4's one transaction refuses the whole push with it. */
  private foreignOwnRow(changes: unknown): string | null {
    const incoming = (changes ?? {}) as Record<string, unknown>;
    for (const [table, owner] of Object.entries(OWNER_COLUMNS)) {
      const rows = incoming[table];
      if (owner !== 'user_id' || !Array.isArray(rows)) continue;
      for (const raw of rows as WireRow[]) {
        const existing = this.table(table).get(String(raw.id));
        if (existing !== undefined && existing.user_id !== this.uid) return table;
      }
    }
    return null;
  }

  private push(changes: unknown): unknown {
    const now = this.now();
    const incoming = (changes ?? {}) as Record<string, unknown>;
    const out: Record<string, WireRow[]> = {};

    // In the pull's order. File 4 stores a diver's versions before the places, which changes nothing
    // here: a version folds only against a public place (`foldVersionAtWrite`), which a push never writes.
    for (const table of SERVER_TABLES.filter((name) => !PULL_ONLY.includes(name))) {
      const rows = incoming[table];
      const taken: WireRow[] = [];
      // File 4's answer: the rows it wrote, then the places held it would not write (#54).
      const answered: WireRow[] = [];
      if (Array.isArray(rows)) {
        for (const raw of rows as WireRow[]) {
          const id = table === 'profiles' ? this.uid : String(raw.id);
          const slot = storeKey(table, this.uid, id);
          const existing = this.table(table).get(slot);
          if (REVIEWED_TABLES.has(table) && existing !== undefined) {
            // A place the caller may not see is left out and answered nowhere.
            if (!readableBy(table, existing, this.uid)) continue;
            if (heldFromPush(existing)) {
              this.fileLateEdit(table, existing, raw);
              answered.push(onWire(table, existing));
              continue;
            }
          }
          // The held row as it was, before the overlay below writes into it: what the trigger's `old` is.
          const held = existing === undefined ? undefined : { ...existing };
          const stored = existing ?? this.blank(table);
          for (const [key, value] of Object.entries(raw)) {
            // What a client does not get to decide (M2b), each refused here as the SQL does.
            if (key === 'created_at' || key === 'updated_at' || key === 'id') continue;
            if (SERVER_OWNED_COLUMNS[table]?.includes(key) === true) continue;
            if (!(key in stored)) continue;
            stored[key] = value;
          }
          stored.id = id;
          stored.created_at = existing?.created_at ?? raw.created_at ?? now;
          stored.updated_at = now;
          const owner = OWNER_COLUMNS[table];
          if (owner !== undefined) stored[owner] = this.uid;
          // #144: file 4 writes `coalesce(incoming.never_expires, false) and incoming.expires_on is null`
          // over the push laid on the held row, so a date wins and a flag left out keeps the held one.
          if (table === 'certifications') stored.never_expires = stored.never_expires === true && stored.expires_on === null;
          if (REVIEWED_TABLES.has(table)) this.decideStatus(stored, held, raw, now);
          if (table === 'place_versions') this.shapeVersion(stored, held);
          this.table(table).set(slot, stored);
          taken.push(onWire(table, stored));
        }
      }
      out[table] = [...taken, ...answered];
    }

    return { server_time: now, changes: out };
  }

  /**
   * File 4's `place_versions` step (#55), on the row the push is about to store. `fields` keeps only the
   * keys the kind may suggest — an unknown kind keeps none, a `fields` that is not an object is `{}`.
   * `waiting` is never the push's: it is the held row's less every key whose pushed value is not the
   * same value as the held one (the app's own `sameValue`, which the real `place_value_equal` mirrors), and
   * `{}` for a new row. `held` is the row as it was before this push.
   */
  private shapeVersion(stored: WireRow, held: WireRow | undefined): void {
    const pushed = isPlainObject(stored.fields) ? stored.fields : {};
    const allowed =
      stored.kind === 'site' ? suggestibleFields('site') : stored.kind === 'center' ? suggestibleFields('centre') : [];
    stored.fields = Object.fromEntries(Object.entries(pushed).filter(([key]) => allowed.includes(key)));
    const before = isPlainObject(held?.fields) ? held.fields : {};
    const marks = isPlainObject(held?.waiting) ? held.waiting : {};
    stored.waiting = Object.fromEntries(
      Object.entries(marks).filter(([key]) => sameWireValue(stored.kind, key, before[key], (stored.fields as Record<string, unknown>)[key])),
    );
    this.foldVersionAtWrite(stored);
  }

  /**
   * File 11's `fold_version_at_write` (#55), on a version as it is stored: each field equal to the public
   * place's value (the position as the pair) goes, with its mark, and a version left with no field is a
   * tombstone. A place the fake does not hold, or that was never public, folds nothing. The fake models
   * this at the push, the one write of a version it makes besides a mark; a mark only adds to `waiting`.
   */
  private foldVersionAtWrite(version: WireRow): void {
    if (!isPlainObject(version.fields)) return;
    const table = version.kind === 'site' ? 'dive_sites' : version.kind === 'center' ? 'dive_centers' : null;
    const place = table === null ? undefined : this.table(table).get(String(version.id));
    const fields: Record<string, unknown> = { ...version.fields };
    if (place !== undefined && place.deleted_at == null && place.approved_at != null) {
      const same = (key: string) => sameWireValue(version.kind, key, fields[key], place[key]);
      const position = same('latitude') && same('longitude');
      const folded = Object.keys(fields).filter((key) => (key === 'latitude' || key === 'longitude' ? position : same(key)));
      if (folded.length > 0) {
        const marks: Record<string, unknown> = isPlainObject(version.waiting) ? { ...version.waiting } : {};
        for (const key of folded) {
          delete fields[key];
          delete marks[key];
        }
        version.fields = fields;
        version.waiting = marks;
      }
    }
    if (Object.keys(fields).length === 0) {
      version.waiting = {};
      version.deleted_at ??= this.now();
    }
  }

  /**
   * File 11's `mark_version_waiting` (#55), called by the suggest RPCs after they file one: each proposed
   * field the caller's live version holds with the same value waits on the suggestion. The position is
   * the pair — marked only when the suggestion and the version both hold both coordinates and both are
   * the same.
   */
  private markVersionWaiting(place: string, proposed: Record<string, unknown>, edit: string): void {
    const version = this.table('place_versions').get(storeKey('place_versions', this.uid, place));
    if (version === undefined || version.deleted_at != null || !isPlainObject(version.fields)) return;
    const own = version.fields;
    const same = (key: string) => key in own && sameWireValue(version.kind, key, own[key], proposed[key]);
    const positionSame = 'latitude' in proposed && 'longitude' in proposed && same('latitude') && same('longitude');
    const marks: Record<string, unknown> = {};
    for (const key of Object.keys(proposed)) {
      const isPosition = key === 'latitude' || key === 'longitude';
      if (isPosition ? positionSame : same(key)) marks[key] = edit;
    }
    if (Object.keys(marks).length === 0) return;
    version.waiting = { ...(isPlainObject(version.waiting) ? version.waiting : {}), ...marks };
    version.updated_at = this.now();
  }

  /**
   * File 4's late edit (#54): the suggestible fields a pushed row carries and changes in a place held,
   * filed as one suggestion under the pusher — nothing for a tombstone, or for a row that changes none
   * of them, and never a position it clears. Compared as JSON, as the SQL compares `jsonb`.
   */
  private fileLateEdit(table: string, existing: WireRow, raw: WireRow): void {
    if (raw.deleted_at != null) return;
    const kind = table === 'dive_sites' ? 'site' : 'center';
    const fields: Record<string, unknown> = {};
    for (const key of suggestibleFields(kind === 'site' ? 'site' : 'centre')) {
      if (!(key in raw) || (COORDINATE_COLUMNS.some((coordinate) => coordinate === key) && raw[key] === null)) continue;
      if (JSON.stringify(raw[key]) !== JSON.stringify(existing[key])) fields[key] = raw[key];
    }
    if (Object.keys(fields).length === 0) return;
    this.lateEdits += 1;
    const id = `late edit ${this.lateEdits}`;
    this.filed[kind].set(id, {
      id,
      target: String(existing.id),
      suggested_by: this.uid,
      fields,
      note: null,
      origin: 'late edit',
      status: 'open',
    });
  }

  /**
   * File 10's trigger, on the row the push is about to store: the status it carries (the held one,
   * or the pushed one laid over it) is the wish. `held` is the row as it was before this push. A
   * position is the pair the SQL makes a point of: both halves, or none. `pushed` is the row as the
   * phone sent it, whose `rejected_at` says which rejection it has seen (file 4's step before the
   * trigger).
   */
  private decideStatus(stored: WireRow, held: WireRow | undefined, pushed: WireRow, now: string): void {
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    const outcome = reviewStatusOf({
      held:
        held === undefined
          ? null
          : {
              status: String(held.status),
              approvedAt: text(held.approved_at),
              rejectedAt: text(held.rejected_at),
              createdBy: text(held.created_by),
            },
      wish: text(stored.status),
      trusted: this.trusted.has(this.uid),
      hasPosition: stored.latitude != null && stored.longitude != null,
      deleted: stored.deleted_at != null,
      seenRejectedAt: text(pushed.rejected_at),
    });
    if (outcome === 'held') {
      stored.status = held?.status;
      return;
    }
    stored.status = outcome.status;
    if (outcome.approve) {
      stored.approved_at = now;
      stored.approved_via = 'trusted';
    }
  }

  /**
   * **`delete_account`, modelled as its foreign keys rather than as its body** — which is the
   * only honest way to model it, because the function itself is one `delete from auth.users`
   * and *"what happens to the other seven tables is decided by their foreign keys in file 2,
   * not by a list here"* (20260902090500_catalogue_rpcs.sql).
   *
   * So this is that table, executed:
   *
   *     dives · certifications · gear_items · place_versions · dive_samples · profiles
   *                                                                     on delete CASCADE
   *                                                                     → the rows go
   *     dive_sites · dive_centers                                       on delete SET NULL
   *                                                                     → the rows stay,
   *                                                                       `created_by` null
   *
   * …and since #54 (pick B) one step after it: a place nobody else ever saw — never shared, taken
   * back or rejected (`approved_at` null and not `pending`), or deleted while it was in review — is
   * erased, as file 10's `erase_place` does it. A place shared, public or still in review, stays.
   *
   * **It answers with the two counts taken BEFORE the delete**, as the SQL does — they are the
   * sentence a departing diver reads, and counted afterwards they would both be whatever a
   * severed `created_by` counts as. They count what stays: public places and those in review.
   *
   * **What it does not model, and neither does anything else here:** whether Postgres will
   * allow the delete at all. `auth.users` is owned by `supabase_auth_admin`, and the migration
   * names that as "the one statement nobody here can verify". This fake cannot answer it and is
   * not evidence about it. **No account has ever been deleted from this repository.**
   *
   * `no_account` is how a test asks for the `28000` the real function raises when `auth.uid()`
   * is null — a call with no session behind it. Set on the server rather than passed as an
   * argument, because the real function **takes no arguments at all** (M2c, deliberately, "so
   * there is no parameter through which another diver's account could be named"), and a fake
   * that accepted one would let a caller drift into passing one.
   */
  noAccount = false;

  private deleteAccount(args: Record<string, unknown>): RpcResult {
    // The real function's own guarantee, asserted rather than assumed: a caller that invented
    // an argument would be handing the server a parameter it does not have.
    if (Object.keys(args).length > 0) {
      throw new Error(`fakeSyncServer: delete_account takes no arguments, got ${Object.keys(args).join(', ')}`);
    }
    // Reported the way PostgREST reports a raised exception — `{ data: null, error }` — and
    // not as a rejected promise: `supabase-js` turns a Postgres error into that shape, and a
    // client tested against a rejection would be tested against the wrong branch of its own
    // error handling.
    if (this.noAccount) {
      return { data: null, error: { message: 'delete_account: no authenticated user', code: '28000' } };
    }

    const mine = (table: ServerTable, owner: string) =>
      this.rows(table).filter((row) => row[owner] === this.uid);
    const unseen = (row: WireRow) => row.approved_at == null && (row.status !== 'pending' || row.deleted_at != null);

    const sitesKept = mine('dive_sites', 'created_by').filter((row) => !unseen(row)).length;
    const centersKept = mine('dive_centers', 'created_by').filter((row) => !unseen(row)).length;

    for (const table of ['dives', 'certifications', 'gear_items', 'place_versions', 'dive_samples', 'profiles'] as const) {
      for (const row of mine(table, table === 'profiles' ? 'id' : 'user_id')) {
        this.table(table).delete(storeKey(table, this.uid, row.id));
      }
    }
    for (const table of ['dive_sites', 'dive_centers'] as const) {
      for (const row of mine(table, 'created_by')) {
        row.created_by = null;
        if (unseen(row)) this.erase(table, row);
      }
    }

    return {
      data: { deleted: true, dive_sites_kept: sitesKept, dive_centers_kept: centersKept },
      error: null,
    };
  }

  /**
   * File 4's `start_over` (#194): every live row of the caller's own in the tables it names
   * (`SWEPT_BY_START_OVER`) becomes a tombstone stamped now, its content kept, as the device's own sweep
   * leaves it. Takes no arguments, as the real function takes none.
   */
  private startOver(args: Record<string, unknown>): RpcResult {
    if (Object.keys(args).length > 0) {
      throw new Error(`fakeSyncServer: start_over takes no arguments, got ${Object.keys(args).join(', ')}`);
    }
    const now = this.now();
    let tombstoned = 0;
    for (const table of SWEPT_BY_START_OVER) {
      for (const row of this.rows(table)) {
        if (row.user_id !== this.uid || row.deleted_at != null) continue;
        row.deleted_at = now;
        row.updated_at = now;
        tombstoned += 1;
      }
    }
    return { data: { tombstoned }, error: null };
  }

  /** File 10's `erase_place`: a place's researched detail and its suggestions go, and the row becomes
   * a tombstone stamped now that keeps only its id, `created_at`, its status and `merged_into` —
   * every other column back to its blank (null, or `[]` for a set). */
  private erase(table: 'dive_sites' | 'dive_centers', row: WireRow): void {
    const id = String(row.id);
    if (table === 'dive_sites') this.details.delete(id);
    const filed = this.filed[table === 'dive_sites' ? 'site' : 'center'];
    for (const [key, edit] of filed) if (edit.target === id) filed.delete(key);
    const now = this.now();
    const kept = { id: row.id, created_at: row.created_at, status: row.status, merged_into: row.merged_into };
    this.table(table).set(id, { ...this.blank(table), ...kept, updated_at: now, deleted_at: now });
  }

  /** File 4's two pulls, which are one shape: `uid` is null for the one that has no account, and says
   * whose download a position belongs to; `reader` is who is asking (`readableBy`). */
  private pull(
    args: Record<string, unknown>,
    tables: readonly ServerTable[],
    uid: string | null,
    reader: string | null,
  ): RpcResult {
    const refused = (message: string): RpcResult => ({ data: null, error: { message, code: '22023' } });
    const size = typeof args.page_size === 'number' ? args.page_size : null;
    if (size !== null && size < 1) return refused('page_size must be at least 1');

    const now = this.now();
    let since = typeof args.last_pulled_at === 'string' ? args.last_pulled_at : '';
    // §7.3, M2b: deliberately a minute behind the clock, so a push that committed after this
    // pull took its snapshot is re-read next time rather than skipped for ever.
    let until = new Date(this.clock - 60_000).toISOString();
    let step = 0;
    let after: readonly [string, string] = [since, LAST_ID];

    if (typeof args.page_after === 'string') {
      const position = readPosition(args.page_after);
      step = tables.findIndex((table) => table === position?.table);
      if (position === null || step === -1 || position.uid !== uid) return refused('not a position of this download');
      ({ since, until } = position);
      after = [position.at, position.id];
    }

    const out: Record<string, WireRow[]> = {};
    let left = size ?? Infinity;
    let next: FakePosition | null = null;
    for (const table of tables.slice(step)) {
      // §7.2's comparison, on the server's side of it: a plain string comparison in the ISO-Z
      // spelling, and nothing filtering `deleted_at`. File 3's SELECT policies first, as RLS
      // narrows a table before the page is counted.
      const rows = this.rows(table)
        .filter((row) => readableBy(table, row, reader) && isAfter(row, after))
        .sort((one, other) => (isAfter(one, keyOf(other)) ? 1 : -1))
        .slice(0, left);
      out[table] = rows.map((row) => onWire(table, row));
      left -= rows.length;
      const last = rows.at(-1);
      if (last !== undefined) next = { uid, since, until, table, at: keyOf(last)[0], id: keyOf(last)[1] };
      after = [since, LAST_ID];
    }

    return {
      data: {
        server_time: now,
        last_pulled_at: until,
        next: left === 0 && next !== null ? JSON.stringify(next) : null,
        changes: out,
      },
      error: null,
    };
  }
}

/** A position as file 4 writes one. `uid` is null for a guest's download. */
interface FakePosition {
  readonly uid: string | null;
  readonly since: string;
  readonly until: string;
  readonly table: string;
  readonly at: string;
  readonly id: string;
}

/** After every id there is, as the SQL's all-`f` uuid is — the ids in these tests are not uuids. */
const LAST_ID = '\uffff';

function readPosition(text: string): FakePosition | null {
  try {
    const read = JSON.parse(text) as Partial<FakePosition> | null;
    const { uid = null, since, until, table, at, id } = read ?? {};
    if (since === undefined || until === undefined || table === undefined || at === undefined || id === undefined) return null;
    return { uid, since, until, table, at, id };
  } catch {
    return null;
  }
}

const keyOf = (row: WireRow): readonly [string, string] => [String(row.updated_at), String(row.id)];

/** File 3's SELECT policies on the two place tables (#54): a place once it has been public, or
 * before that its creator's alone. `reader` is null for a guest, who is nobody's creator. The fake
 * reads every other table whole, as it always has. */
function readableBy(table: string, row: WireRow, reader: string | null): boolean {
  // A diver's own rows are theirs alone (file 3's SELECT policies on the four personal tables,
  // #115, and file 11's on a diver's versions, #55): the pull answers them to their owner, and to nobody else.
  if (OWNER_COLUMNS[table] === 'user_id') return reader !== null && row.user_id === reader;
  if (!REVIEWED_TABLES.has(table) || row.approved_at != null) return true;
  return reader !== null && row.created_by === reader;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** "The same value" for a version's field, read from the app's own rule (`sameValue`), the wire name
 * mapped to the row key first as the phone does; the position's halves are their own. */
function sameWireValue(kind: unknown, field: string, one: unknown, other: unknown): boolean {
  return sameValue(placeFieldKey(kind === 'center' ? 'center' : 'site', field), one, other);
}

/** A place file 4 never writes from a push (#54): public, or with any status but the two a creator
 * may change — file 3's UPDATE policy's own-row clause, turned round. */
function heldFromPush(row: WireRow): boolean {
  return row.approved_at != null || !NEVER_PUBLIC.has(String(row.status));
}

function isAfter(row: WireRow, [at, id]: readonly [string, string]): boolean {
  const [rowAt, rowId] = keyOf(row);
  return rowAt > at || (rowAt === at && rowId > id);
}

/**
 * A client for a test of the protocol itself, where one account is signed in from beginning to end: the
 * fake's own, standing in for the account's (#186). What holds a sync to its account is tested in
 * `cloud/accountClient.test.ts` and `cloud/syncEngine.test.ts`.
 */
export type ProtocolClient = SupabaseClient & AccountClient;

/** The session of whoever is signed in to the fake: the account, and a token that names it. */
export function fakeSession(server: FakeSyncServer) {
  return { user: { id: server.uid, email: server.email }, access_token: `token-${server.renewals}-of-${server.uid}` };
}

/**
 * The fake dressed as the parts of a Supabase client this app's sync path touches: `rpc`, and
 * the `auth.getSession` that `cloud/syncEngine.ts` asks before it runs anything at all.
 *
 * **Signed in by default**, because that is the state every test of the protocol itself is
 * about — `cloud/sync.test.ts` and `cloud/localLogbook.test.ts` call the RPCs directly and
 * never look at this. `session: null` is how a test says *a guest*, and `session: 'unreadable'`
 * how it says *a keychain that will not answer*; §7.5 gives those two the same outcome and the
 * engine's own tests are what prove it.
 *
 * It is deliberately not a model of auth. Nothing here checks a token beyond whose it is, and `push_changes`'
 * real gate is RLS on the server, which this fake does not model either (see the docblock
 * above) — what it models is the one question the client asks itself before it dials.
 */
export function fakeSupabaseClient(
  server: FakeSyncServer,
  options: { readonly session?: 'signedIn' | null | 'unreadable' } = {},
) {
  // `'session' in options`, never `??`: `null` is a value this function has a meaning for —
  // a guest — and `options.session ?? 'signedIn'` would silently sign that guest back in,
  // which is a test asserting the opposite of what it says.
  let session = 'session' in options ? options.session : 'signedIn';
  return {
    // supabase-js reads the keychain for every RPC's token (`_getSessionToken` →
    // `auth.getSession()`), so a keychain that will not answer fails the call too — reaching the
    // server here regardless is how a test once passed that a real phone would fail (PR #105). A
    // request that brings its own token is answered for that one (#186); any other is answered for
    // whoever is signed in when it goes out.
    rpc: (rpc: string, args?: Record<string, unknown>) =>
      fakeRequest(async (authorization) => {
        if (session === 'unreadable') throw new Error('fakeSyncServer: the keychain refused');
        if (authorization !== null) return server.callAs(authorization, rpc, args);
        return session === null ? server.callAsGuest(rpc, args) : server.call(rpc, args);
      }),
    auth: {
      getSession: async () => {
        if (session === 'unreadable') throw new Error('fakeSyncServer: the keychain refused');
        return { data: { session: session === 'signedIn' ? fakeSession(server) : null }, error: null };
      },
      // Ending the session on this phone (#115's refusal, sign-out's last step): the next read is a guest's.
      signOut: async () => {
        server.signOuts += 1;
        if (session === 'signedIn') session = null;
        return { error: null };
      },
    },
  };
}
