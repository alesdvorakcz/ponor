import fs from 'node:fs';
import path from 'node:path';

/**
 * How `supabase/migrations/` is read, for the two checks that read it.
 *
 * `src/db/schemaParity.test.ts` (M2a) ties the Postgres schema to `src/db/schema.ts`;
 * `src/db/syncRpcParity.test.ts` (M2b) ties §7's two sync RPCs to that same schema. Both need
 * to turn migration text into statements, and the second needs to reach inside a function
 * body as well. Two readers would be §4.1's defining defect installed in the one place this
 * project has explicitly built to distrust it — and the copy that got it wrong would be the
 * one nobody mutated. `src/testing/` is where §4.1 puts a guard shared by more than one test.
 *
 * ── The discipline, which is the whole reason these readers are hand-written ──────────────
 *
 * **Everything here throws on input it has not been taught.** A reader that skims for what it
 * recognises and shrugs at the rest fails in the one direction that matters here: a column,
 * a statement or an upsert it cannot read is one it silently reports as *absent*, and
 * "absent from both sides" is what a parity check calls agreement. So an unknown statement
 * head, an unreadable column, a block comment, an insert whose shape has changed — each is an
 * exception that turns the suite red and demands to be taught. That is the correct direction
 * for a check whose entire job is to notice that something changed.
 *
 * **What none of it proves is that the SQL runs.** No Postgres executes here; the migrations
 * have never been applied by anyone, by design (the credentials that could apply them must
 * not exist in this public repository). These readers check what the SQL *says*.
 */

// ──────────────────────────────────────────────────────────────────────────────────────
// One fact about the schema that both parity checks need
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Tables that exist on this server and take **no part in §7's sync**, with the reason each.
 *
 * It lives here rather than in either test because both need it and they would disagree:
 * `schemaParity` scopes §6's "all synced tables carry `created_at`, `updated_at` and
 * `deleted_at`" by it, and `syncRpcParity` scopes "`push_changes` carries every column of
 * every table" by it. Written twice, a table could be unsynced in one file and synced in the
 * other, and the check that mattered would be the one nobody edited (§4.1).
 *
 * Both readers assert that every key here is a real table in the migrations, so a stale entry
 * fails as loudly as a missing one — an exception list you have to edit deliberately.
 */
export const UNSYNCED_TABLES: Record<string, string> = {
  center_edits:
    "#54's suggestions for dive centres, the twin of `site_edits` and unsynced for the same reasons: " +
    'filed online by `suggest_center_edit` or by `file_late_edit` for the push, read by an admin, never ' +
    'pushed or pulled, no SQLite counterpart and no `deleted_at`.',
  site_edits:
    "§5's review queue (M2c). A suggestion is made online by an RPC call, about a row the " +
    'device already has, or filed by `file_late_edit` (file 10) from a pushed edit of a public ' +
    'place (#54), and is read by an admin in Studio — so it is never pushed, never pulled, and has ' +
    'no SQLite counterpart. ' +
    'That is also why it carries no `deleted_at`: §6 gives the tombstone column to synced tables, ' +
    'and here `status` already says whether a suggestion is open, applied or rejected.',
  site_duplicate_suspicions:
    "§5's duplicate flag (M2q): \"the server reruns the fuzzy check and flags likely " +
    'duplicates for a one-tap merge by the creator". Written by `push_changes` as a side ' +
    'effect of a site arriving, read by that site\'s creator and by an admin in Studio, and ' +
    'never travelling: resolving one means writing `status`/`merged_into` on a community ' +
    'row, which no client may push, so a device holding a copy could only display it. No ' +
    '`deleted_at`, for `site_edits`\' reason — the tombstone column is §7\'s, and `status` ' +
    'already carries open · dismissed · merged.',
  dive_site_details:
    "#91's rich row per researched site. A phone reads it one site at a time through " +
    '`site_details` (file 9) and keeps the answer in its own `site_details_cache`, so it is never ' +
    'pushed and never pulled: its shape can grow after release without an old build to break. No ' +
    '`deleted_at` — nothing propagates it; the RPC answers null for a site with no row.',
  catalogue_provenance:
    "#91, for #76 step 3's import: which source and source id each imported place came from, and " +
    'the values that source gave last time. Server-only by design (§5): `pull_changes` sends whole ' +
    'rows, so a column on the place itself would reach every phone.',
  dive_site_facts:
    '#91: every fact research recorded, with its source and evidence quote, for the admin (#56). ' +
    'Quotes from other people\'s pages are evidence, never content, so no client reads it.',
  dive_site_review_notes:
    "#91: research's doubts about a place's identity and the conflicts between its sources, for " +
    "the admin's queue. `status` carries open · resolved, so it needs no tombstone.",
  center_site_links:
    '#196: which sites a dive centre goes to, who says so and with what quote. A phone pulls the list made ' +
    'from it, `dive_centers.site_ids`, and never the evidence, which is other people\'s words. No ' +
    '`deleted_at`: research\'s rows are deleted, and a person\'s keeps `removed_at`, its own meaning.',
  site_pictures:
    '#267: a site\'s pictures, whose each is and who says so. A phone pulls the list made from it, ' +
    '`dive_sites.pictures`. No `deleted_at`: the loader deletes its own rows, and `removed_at` keeps one an ' +
    'admin took off.',
  contributors:
    "#54: the admin's word on a diver's trust, set in Studio and read only by `is_trusted` (file " +
    '10). A phone learns the one answer it needs through `my_standing`, so the row never travels. ' +
    'No `deleted_at`: it goes with the account, and a null `trust` is the absence of a word.',
  review_settings:
    '#54: how many approvals through review make a diver trusted, one row the admin edits in ' +
    'Studio. Server-only: nothing on a phone reads the number, only `my_standing`\'s answer.',
  reports:
    "#57: a diver's report on a place, filed online by `report_place` and read by the admin, so it is " +
    'never pushed or pulled and has no SQLite counterpart (the phone keeps its own queue of unsent ' +
    'reports). `status` carries open · acted · dismissed · closed, so it needs no tombstone.',
  flagged_words:
    "#57: the admin's word list, read only by the filter (`moderation.text_flagged`, file 12) as its " +
    'owner. Server-only: a phone never sees a word, or a diver could learn the list. No `deleted_at`: ' +
    'a word is removed by pasting the list again without it.',
  admins:
    "#56: who the admin is, one row per admin account, written in Studio by the owner and read only " +
    'by `require_admin` and `caller_is_admin` (file 13) as their owner. Server-only: a phone never ' +
    'learns who the admin is. No `deleted_at`: an admin is removed by deleting the row.',
  mail_settings:
    "#14: how many mails the provider sends in a day, one row the owner writes in Studio when the plan " +
    'changes. Server-only: a phone learns yes or no through `mail_limit_reached`, never the number.',
  mail_days:
    '#14: how many auth mails went out on each day, counted by the trigger on `auth.users` and read by ' +
    "the same question and the admin's mails. Server-only, with no address and no account in it. No " +
    '`deleted_at`: a day is never taken back.',
  name_flags:
    "#147: whether a word from the admin's list is in a diver's name or username, written by file 15's " +
    "trigger as its owner and read by the admin's functions. Server-only, so a diver cannot learn the list " +
    'by reading their own stamp. No `deleted_at`: it goes with the account.',
  reviews:
    '#43: the public copy of what a dive or a diver says of a place, made by the trigger on `dives` or by ' +
    '`save_center_review` and read through file 19\'s functions, one page at a time. A phone pushes the dive it ' +
    'is made from and never the copy. No `deleted_at`: a review taken back is deleted, since its words must go.',
  review_updates:
    "#43: what a writer added under a review after its week, sent by `save_review_update` and read with the " +
    'review. No `deleted_at`: it goes with the review.',
  diver_blocks:
    "#43: who does not want to read whom, set online by `block_diver` and applied to every read by the server, " +
    'so no phone needs the list. No `deleted_at`: a block taken off is deleted.',
};

/**
 * The subset of `UNSYNCED_TABLES` that §7's own RPCs nevertheless **write**, with the reason.
 *
 * It exists because "unsynced" and "unmentioned" were one idea until M2q and are two now. The
 * check `syncRpcParity` runs over the first list is that the sync file does not so much as name
 * such a table — which is the right rule for `dive_site_details`, which a phone reads one site at
 * a time and a pull must never carry. `site_duplicate_suspicions` is named there on purpose: §5
 * puts the recheck at the moment a site is pushed, and only the server can tell an arrival from a
 * retry. (#54's late edits are not here: the push files them through file 10's `file_late_edit`,
 * because no client role writes the suggestion tables, so the sync file names neither.) So the
 * guard is narrowed rather than dropped — a table here may be written, and must still take no
 * part in the protocol: not in push's table allow-list, not a payload key, not read back into a
 * response, not handed to `sync_reject_unknown_keys`.
 *
 * Keep it that way. A table that appears on this list *and* in the protocol is a table the
 * client would be told about, and the reason each of these is unsynced is that it must not be.
 */
export const SYNC_SIDE_EFFECT_TABLES: Record<string, string> = {
  site_duplicate_suspicions:
    '§5: "when a site created offline is pushed, the server reruns the fuzzy check and flags ' +
    'likely duplicates" (M2q). `push_changes` inserts into it for the sites this server has ' +
    'not seen before, inside the one `exception` block in that file, and never reads it back ' +
    'or mentions it in the response — so the flag is written where §5 asks for it and the ' +
    'protocol §7 describes is unchanged.',
};

/**
 * Tables §7 **pulls and never pushes**, with the reason each (#91).
 *
 * Both parity checks need it and would disagree if each held a copy: `schemaParity` exempts these
 * from the dirty flag every pushed table carries, and `syncRpcParity` holds `pull_changes` to every
 * synced table and `push_changes` to every synced table but these. A table here is on both sides,
 * column for column, and carries §6's three timestamps like any synced table; what it lacks is a
 * writer on the phone.
 */
export const PULL_ONLY_TABLES: Record<string, string> = {
  dive_regions:
    "#91's curated list of dive regions, which every phone reads for the *country · region* line " +
    'and the region filter. The import and the admin write it; no phone does, so it has no dirty ' +
    'flag and `push_changes` refuses it as an unknown table.',
};

/**
 * The other direction: what exists **only on the device** and must therefore never be named by
 * §7's RPCs, with the reason each. `UNSYNCED_TABLES` above is a table Postgres has that the
 * protocol skips; these are things Postgres does not have at all.
 *
 * Shared between the two parity checks for the same reason that list is: `schemaParity`
 * classifies them as local-only against `src/db/schema.ts`, and `syncRpcParity` asserts that
 * no RPC mentions them. Written twice, a column could be local in one file and on the wire in
 * the other, and the check that mattered would be the one nobody edited (§4.1). Both ends are
 * verified — every name here must really be absent from the Postgres schema, and really
 * present on the device.
 */
export const DEVICE_ONLY_TABLES: Record<string, string> = {
  settings:
    '§6, "Local only": units, locale, hidden groups and the dives_before offset. The one ' +
    'value that does travel — dives_before — syncs into profiles.dives_before, so the ' +
    'table itself has no server counterpart.',
  sync_state:
    '§6, "Local only", and M2d built it: where §7.3\'s pull watermark lives. It is the ' +
    "SERVER's timestamp kept on the device, so a copy of it on the server would be the " +
    'server storing what it already knows, per device, for no reader.',
  site_details_cache:
    "#91: the last copy of a site's researched detail this phone fetched through `site_details`, " +
    "kept as the RPC's JSON document so a page opened once works offline. The server's own table " +
    '(`dive_site_details`) has another shape and is never synced; this is a cache, not a mirror.',
  queued_suggestions:
    "#54: corrections the diver sent while maybe offline, waiting for the sync to file them through " +
    "`suggest_site_edit` / `suggest_center_edit`. The server's copy is `site_edits` / `center_edits`, " +
    'filed by the RPC; the phone keeps no mirror of it, only what is still to go.',
  queued_reports:
    '#57: reports of a public place the diver sent while maybe offline, waiting for the sync to file ' +
    "them through `report_place`. The server's copy is `reports`, filed by the RPC; the phone keeps " +
    'no mirror of it, only what is still to go.',
};

/**
 * Columns that exist only on the device. One so far: §7.1's dirty flag.
 *
 * It is on every table §7 pushes and on no table in Postgres, and it must stay that way in
 * both directions. A `dirty` column on the server would be one device's bookkeeping visible
 * to another; a `dirty` key in a push payload is refused outright by
 * `sync_reject_unknown_keys`, which would take the diver's whole sync down.
 */
export const DEVICE_ONLY_COLUMNS: Record<string, string> = {
  dirty:
    "§7.1: \"rows flagged dirty go up … the client clears its flags\". Which rows this " +
    'device still owes the server is a fact about this device alone, and the server neither ' +
    'has the column nor would accept the key.',
};

// ──────────────────────────────────────────────────────────────────────────────────────
// Statements
// ──────────────────────────────────────────────────────────────────────────────────────

export interface ParsedColumn {
  readonly name: string;
  readonly notNull: boolean;
  /** Everything after the column name, lowercased — what the type/default assertions read. */
  readonly definition: string;
}

export interface ParsedTable {
  readonly name: string;
  readonly columns: readonly ParsedColumn[];
}

export interface ParsedSql {
  readonly tables: readonly ParsedTable[];
  /** Every statement, comments stripped and whitespace collapsed. */
  readonly statements: readonly string[];
}

/**
 * Statement heads this schema legitimately contains and that say nothing about a column
 * set. Anything not on this list throws — including `alter table ... add column`, which is
 * exactly the shape a future migration would drift through, and which this parser must be
 * taught to fold into the column set before it can be used.
 */
const IGNORED_STATEMENT_HEADS = [
  'set ',
  'create schema ',
  'create extension ',
  'create index ',
  'create unique index ',
  // M2j: file 6 drops the two raw-name trigram indexes it replaces with folded ones. A `drop
  // index` says nothing about a column set, which is what this parser reads — but it is on
  // this list rather than absent from it, so that the day one appears naming a table's only
  // index it is a line somebody wrote on purpose.
  'drop index ',
  // #31: a signature change is a `drop function` and a new `create` (supabase/README.md).
  'drop function ',
  'create policy ',
  'drop policy ',
  // Two heads are ignored here **so that the assertions in schemaParity.test.ts can be the
  // thing that rejects them**, rather than the parser throwing first. A guarantee whose
  // violation never reaches its own assertion is an assertion that can never fail — this
  // project's most-repeated defect, and it was in that file until it was mutation-tested. A
  // trigger and an enum type both parse cleanly now and are refused by name.
  'create trigger ',
  'create or replace trigger ',
  'create type ',
  'create or replace function ',
  'create function ',
  // #54: file 10's `review_queue`, the admin's view. A view has no columns of its own to check
  // against the device; it stays in `statements`, where reviewParity pins it as the only view and
  // holds it to `security_invoker`. `create view` and `create materialized view` still throw.
  'create or replace view ',
  'grant ',
  'revoke ',
  'comment on ',
  // #57: file 12's anonymous block that schedules the daily summary where pg_cron and pg_net are
  // on. Its body is code this parser does not read, and code could hide a column change, so it
  // stays in `statements`, where reviewParity pins the one block whole: any other `do` fails there.
  'do ',
];

/**
 * The only statements that call a function rather than declare something (#147): file 15 ends by giving
 * every account without one a username. Named whole, so any other call is still a statement this parser
 * has not been taught.
 */
const ALLOWED_CALLS = ['select public.give_every_account_a_profile()'];

/** The only `alter table` forms that are not a column-set change. */
const ALLOWED_ALTER_TABLE = /^alter table \S+ (enable|disable|force|no force) row level security$/;

/**
 * Strips `--` comments and splits on `;`, both **outside** string and dollar-quoted
 * literals. The quote-awareness is not decoration: `'[]'::jsonb` and the `$$ … $$` bodies
 * the sync RPCs arrive as both contain characters that a naive split would cut a statement
 * in half on.
 */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let index = 0;

  while (index < sql.length) {
    const rest = sql.slice(index);

    // A dollar-quoted body ($$ … $$ or $tag$ … $tag$) is copied through whole.
    const dollar = /^\$[A-Za-z_]*\$/.exec(rest);
    if (dollar) {
      const tag = dollar[0];
      const end = sql.indexOf(tag, index + tag.length);
      if (end === -1) throw new Error(`Unterminated dollar-quoted string opened with ${tag}`);
      current += sql.slice(index, end + tag.length);
      index = end + tag.length;
      continue;
    }

    const char = sql[index];

    if (char === "'") {
      const end = sql.indexOf("'", index + 1);
      if (end === -1) throw new Error('Unterminated string literal');
      current += sql.slice(index, end + 1);
      index = end + 1;
      continue;
    }

    if (char === '"') {
      const end = sql.indexOf('"', index + 1);
      if (end === -1) throw new Error('Unterminated quoted identifier');
      current += sql.slice(index, end + 1);
      index = end + 1;
      continue;
    }

    if (rest.startsWith('--')) {
      const newline = sql.indexOf('\n', index);
      index = newline === -1 ? sql.length : newline;
      continue;
    }

    if (rest.startsWith('/*')) {
      throw new Error('Block comments are not supported by the schema-parity parser');
    }

    if (char === ';') {
      statements.push(current);
      current = '';
      index += 1;
      continue;
    }

    current += char;
    index += 1;
  }

  if (current.trim() !== '') throw new Error(`Trailing SQL with no terminating ";": ${current.trim()}`);

  return statements.map((statement) => statement.replace(/\s+/g, ' ').trim()).filter((s) => s !== '');
}

/** Splits a `create table` body on commas at paren depth 0 — `geography(Point, 4326)` stays whole. */
function splitColumnDefinitions(body: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;

  for (const char of body) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);

  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

/** Table-level constraints, which are not columns and must not be counted as one. */
const TABLE_CONSTRAINT_HEADS = /^(constraint|primary key|foreign key|unique|check|exclude|like)\b/;

const COLUMN_NAME = /^("?)([a-z_][a-z0-9_]*)\1\s+(.+)$/is;

function parseCreateTable(statement: string): ParsedTable {
  const header = /^create table (?:if not exists )?(?:public\.)?("?)([a-z_][a-z0-9_]*)\1 \(/i.exec(statement);
  const tableName = header?.[2];
  if (tableName === undefined) throw new Error(`Unreadable create table header: ${statement.slice(0, 80)}`);

  const open = statement.indexOf('(');
  const close = statement.lastIndexOf(')');
  if (close <= open) throw new Error(`Unbalanced parentheses in: ${statement.slice(0, 80)}`);

  const columns: ParsedColumn[] = [];
  for (const definition of splitColumnDefinitions(statement.slice(open + 1, close))) {
    if (TABLE_CONSTRAINT_HEADS.test(definition.toLowerCase())) continue;

    const match = COLUMN_NAME.exec(definition);
    const name = match?.[2];
    const remainder = match?.[3];
    if (name === undefined || remainder === undefined) {
      throw new Error(`Unreadable column definition: ${definition}`);
    }

    const rest = remainder.toLowerCase();
    columns.push({
      name: name.toLowerCase(),
      // A primary key is NOT NULL in Postgres whether or not the words are written, and
      // Drizzle reports the SQLite side the same way — so reading only `not null` here
      // would report every `id` column as a mismatch and teach the next reader to loosen
      // the comparison.
      notNull: /\bnot\s+null\b/.test(rest) || /\bprimary\s+key\b/.test(rest),
      definition: rest,
    });
  }

  if (columns.length === 0) throw new Error(`No columns parsed from: ${statement.slice(0, 80)}`);

  return { name: tableName.toLowerCase(), columns };
}

export function parseMigrationSql(sql: string): ParsedSql {
  const statements = splitStatements(sql);
  const tables: ParsedTable[] = [];

  for (const statement of statements) {
    const lower = statement.toLowerCase();

    if (/^create table\b/.test(lower)) {
      tables.push(parseCreateTable(statement));
      continue;
    }
    if (/^alter table\b/.test(lower)) {
      if (ALLOWED_ALTER_TABLE.test(lower)) continue;
      throw new Error(`alter table form the parity parser has not been taught: ${statement}`);
    }
    if (IGNORED_STATEMENT_HEADS.some((head) => lower.startsWith(head))) continue;
    if (ALLOWED_CALLS.includes(lower)) continue;

    throw new Error(`Statement the parity parser has not been taught: ${statement.slice(0, 120)}`);
  }

  return { tables, statements };
}

// ──────────────────────────────────────────────────────────────────────────────────────
// Files
// ──────────────────────────────────────────────────────────────────────────────────────

export const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'supabase', 'migrations');

export function migrationFiles(): string[] {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  if (files.length === 0) throw new Error(`No .sql files in ${MIGRATIONS_DIR}`);
  return files;
}

/** Every migration, parsed and concatenated in the order the owner applies them. */
export function readMigrations(): ParsedSql {
  const tables: ParsedTable[] = [];
  const statements: string[] = [];
  for (const file of migrationFiles()) {
    const parsed = parseMigrationSql(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
    tables.push(...parsed.tables);
    statements.push(...parsed.statements);
  }
  return { tables, statements };
}

export function readMigrationFile(name: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8');
}

// ──────────────────────────────────────────────────────────────────────────────────────
// Function bodies — what §7's two RPCs actually are
// ──────────────────────────────────────────────────────────────────────────────────────
//
// `splitStatements` above deliberately copies a `$$ … $$` body through **whole**, comments
// and all, and then collapses its whitespace. That is right for the schema check, which only
// ever reads statement heads — and useless here, because a collapsed body turns every `--`
// comment inside it into a swallow-the-rest-of-the-line hazard. So the function reader below
// scans with the same rules and strips comments *inside* bodies too.

export interface ParsedFunction {
  /** `public.push_changes`. */
  readonly name: string;
  /** The declared argument list, whitespace-collapsed and lowercased. */
  readonly args: string;
  /** Everything between the argument list and the opening `$$`, lowercased and collapsed. */
  readonly attributes: string;
  /** The body, comments stripped, whitespace collapsed. */
  readonly body: string;
}

/**
 * Strips `--` comments everywhere — including inside a `$$ … $$` body, which is what makes
 * this different from `splitStatements` — and splits on `;` outside strings and bodies.
 *
 * Assumes ordinary `'…'` literals with `''` doubling. `E'…'` backslash escapes are not
 * taught, and neither are nested dollar-quote tags; both throw rather than being guessed at.
 */
function splitStatementsStrippingBodyComments(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let index = 0;
  let dollarTag: string | null = null;

  while (index < sql.length) {
    const rest = sql.slice(index);
    const char = sql[index];

    if (char === "'") {
      // Copy the literal through, honouring '' as an escaped quote.
      let end = index + 1;
      for (;;) {
        const close = sql.indexOf("'", end);
        if (close === -1) throw new Error('Unterminated string literal');
        if (sql[close + 1] === "'") {
          end = close + 2;
          continue;
        }
        end = close + 1;
        break;
      }
      current += sql.slice(index, end);
      index = end;
      continue;
    }

    if (/^[eE]'/.test(rest)) throw new Error('E\'\' string literals are not taught to this reader');

    const dollar = /^\$[A-Za-z_]*\$/.exec(rest);
    if (dollar) {
      const tag = dollar[0];
      if (dollarTag === null) {
        dollarTag = tag;
      } else if (dollarTag === tag) {
        dollarTag = null;
      } else {
        throw new Error(`Nested dollar-quote tag ${tag} is not taught to this reader`);
      }
      current += tag;
      index += tag.length;
      continue;
    }

    if (rest.startsWith('--')) {
      const newline = sql.indexOf('\n', index);
      index = newline === -1 ? sql.length : newline;
      // Keep a space so `end -- note\n$$` does not become `end$$`.
      current += ' ';
      continue;
    }

    if (rest.startsWith('/*')) throw new Error('Block comments are not taught to this reader');

    if (char === ';' && dollarTag === null) {
      statements.push(current);
      current = '';
      index += 1;
      continue;
    }

    current += char;
    index += 1;
  }

  if (dollarTag !== null) throw new Error(`Unterminated dollar-quoted body opened with ${dollarTag}`);
  if (current.trim() !== '') throw new Error(`Trailing SQL with no terminating ";": ${current.trim()}`);

  return statements.map((statement) => statement.replace(/\s+/g, ' ').trim()).filter((s) => s !== '');
}

/** Index of the paren matching the `(` at `open`, ignoring parens inside `'…'`. */
export function matchParen(text: string, open: number): number {
  if (text[open] !== '(') throw new Error(`Expected "(" at ${open} in: ${text.slice(open, open + 40)}`);
  let depth = 0;
  let index = open;
  while (index < text.length) {
    const char = text[index];
    if (char === "'") {
      const close = text.indexOf("'", index + 1);
      if (close === -1) throw new Error('Unterminated string literal');
      index = close + 1;
      continue;
    }
    if (char === '(') depth += 1;
    if (char === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  throw new Error(`Unbalanced parentheses from ${open} in: ${text.slice(open, open + 60)}`);
}

/** Splits on commas at paren depth 0, ignoring commas inside `'…'`. */
export function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let index = 0;

  while (index < text.length) {
    const char = text[index];
    if (char === "'") {
      const close = text.indexOf("'", index + 1);
      if (close === -1) throw new Error('Unterminated string literal');
      current += text.slice(index, close + 1);
      index = close + 1;
      continue;
    }
    if (char === '(' || char === '[') depth += 1;
    if (char === ')' || char === ']') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      index += 1;
      continue;
    }
    current += char;
    index += 1;
  }
  parts.push(current.trim());

  return parts.filter((part) => part !== '');
}

/**
 * Reads a migration made of `create or replace function` statements, plus the `grant` and
 * `revoke` lines that decide who may call them, plus the index DDL and the `drop function` below.
 * Anything else throws.
 *
 * **Indexes are on the list only because M2j put two of them in an RPC file, and the reason is
 * worth keeping.** They index `public.name_fold(name)` — a function that file defines — and an
 * index cannot call a function that does not exist yet, so they cannot live with the other
 * indexes in the schema migration. They are *skipped* here rather than parsed: this reader
 * answers "what do these functions say", and `catalogueRpcParity.test.ts` reads the index
 * statements out of the raw file text, because what matters about them is that their
 * expression is character-for-character the one the queries compare.
 */
const IGNORED_FUNCTION_FILE_HEADS = [
  'grant',
  'revoke',
  'create index',
  'create unique index',
  'drop index',
  // #31: a signature change is a drop and a create (supabase/README.md); catalogueRpcParity pins which.
  'drop function',
  // #59: file 8's two triggers. Skipped as functions, kept in `statements`, where
  // textCapsParity pins each one and schemaParity refuses any other.
  'create or replace trigger',
  // #91: file 9 keeps its tables beside the one function that reads them. Their columns are
  // `readMigrations`' to read and schemaParity's to check; here they are statements, which
  // siteResearchParity holds to RLS on and everything revoked.
  'create table',
  'alter table',
  // #54: file 10's `review_queue`, kept as a statement for reviewParity to pin.
  'create or replace view',
  // #14: file 14's schedule. Its body is read by nobody here; reviewParity pins every `do` block of
  // every file whole, so one more, or anything added to one, fails there.
  'do',
];

export interface ParsedFunctionSql {
  readonly functions: readonly ParsedFunction[];
  readonly statements: readonly string[];
}

export function parseFunctionSql(sql: string): ParsedFunctionSql {
  const statements = splitStatementsStrippingBodyComments(sql);
  const functions: ParsedFunction[] = [];

  for (const statement of statements) {
    const lower = statement.toLowerCase();

    if (IGNORED_FUNCTION_FILE_HEADS.some((head) => lower.startsWith(`${head} `))) continue;

    if (!/^create or replace function\b/.test(lower)) {
      throw new Error(`Statement the RPC reader has not been taught: ${statement.slice(0, 120)}`);
    }

    const header = /^create or replace function\s+(public\.[a-z_][a-z0-9_]*)\s*\(/i.exec(statement);
    const name = header?.[1];
    if (header === null || name === undefined) {
      throw new Error(`Unreadable create function header: ${statement.slice(0, 120)}`);
    }

    const open = statement.indexOf('(', header[0].length - 1);
    const close = matchParen(statement, open);
    const args = statement.slice(open + 1, close).trim().toLowerCase();

    const afterArgs = statement.slice(close + 1);
    const tag = /\$[A-Za-z_]*\$/.exec(afterArgs);
    if (tag === null) throw new Error(`Function ${name} has no dollar-quoted body`);
    const bodyStart = tag.index + tag[0].length;
    const bodyEnd = afterArgs.indexOf(tag[0], bodyStart);
    if (bodyEnd === -1) throw new Error(`Function ${name} has an unterminated body`);

    functions.push({
      name: name.toLowerCase(),
      args,
      attributes: afterArgs.slice(0, tag.index).trim().toLowerCase(),
      body: afterArgs.slice(bodyStart, bodyEnd).trim(),
    });
  }

  if (functions.length === 0) throw new Error('No create function statements found');

  return { functions, statements };
}

// ──────────────────────────────────────────────────────────────────────────────────────
// Upserts, read as data rather than as text
// ──────────────────────────────────────────────────────────────────────────────────────

export interface ParsedUpsert {
  readonly table: string;
  /** The alias the `returning` clause names, so the caller can check what is rendered. */
  readonly alias: string;
  /** The `on conflict (...)` columns, without spaces: `id`, or `user_id,id` for #55's place_versions. */
  readonly conflictTarget: string;
  /** Column name → the expression that supplies it on INSERT, in declaration order. */
  readonly inserted: ReadonlyMap<string, string>;
  /** Column name → the expression that supplies it in `do update set`. */
  readonly updated: ReadonlyMap<string, string>;
}

/**
 * The one insert shape this reader has been taught, spelled out so that changing it is a
 * deliberate act rather than a silent loss of coverage:
 *
 *   insert into public.<table> as <alias> ( <columns> )
 *   select <values> from incoming
 *   on conflict (id) do update set <assignments>      (a table keyed by more than `id` names its key)
 *   returning <alias>.*
 *
 * Every other shape throws. The column list and the value list are **zipped**, and a length
 * mismatch throws too — a values list one item short of its column list is a real Postgres
 * error, but it is also the kind of edit that would otherwise quietly shift every assertion
 * about "which expression fills which column" by one.
 */
export function parseUpserts(body: string): ParsedUpsert[] {
  const upserts: ParsedUpsert[] = [];
  const INSERT = /insert into public\.([a-z_][a-z0-9_]*) as ([a-z_][a-z0-9_]*) \(/gi;

  for (let match = INSERT.exec(body); match !== null; match = INSERT.exec(body)) {
    const table = match[1];
    const alias = match[2];
    if (table === undefined || alias === undefined) throw new Error('Unreadable insert header');

    const open = match.index + match[0].length - 1;
    const close = matchParen(body, open);
    const columns = splitTopLevel(body.slice(open + 1, close));

    const rest = body.slice(close + 1);
    const CLAUSES = / select (.+?) from incoming on conflict \(([a-z_, ]+)\) do update set (.+?) returning /i.exec(rest);
    if (CLAUSES === null) {
      throw new Error(`Upsert on ${table} is not in the shape the RPC reader has been taught`);
    }
    const valuesText = CLAUSES[1];
    const conflictTarget = CLAUSES[2]?.replace(/\s+/g, '');
    const updatesText = CLAUSES[3];
    if (valuesText === undefined || conflictTarget === undefined || updatesText === undefined) throw new Error('Unreadable upsert clauses');

    const values = splitTopLevel(valuesText);
    if (values.length !== columns.length) {
      throw new Error(
        `Upsert on ${table} lists ${columns.length} columns and ${values.length} values`,
      );
    }

    const inserted = new Map<string, string>();
    columns.forEach((column, index) => {
      const value = values[index];
      if (value === undefined) throw new Error(`Missing value for ${table}.${column}`);
      inserted.set(column, value);
    });

    const updated = new Map<string, string>();
    for (const assignment of splitTopLevel(updatesText)) {
      const parts = /^([a-z_][a-z0-9_]*) = (.+)$/is.exec(assignment);
      const column = parts?.[1];
      const expression = parts?.[2];
      if (column === undefined || expression === undefined) {
        throw new Error(`Unreadable "do update set" assignment on ${table}: ${assignment}`);
      }
      updated.set(column, expression);
    }

    upserts.push({ table, alias, conflictTarget, inserted, updated });
  }

  return upserts;
}

// ──────────────────────────────────────────────────────────────────────────────────────
// Reading the names a function body uses
// ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Column references of the form `<qualifier>.<name>`, ignoring `public.`-style schema names.
 *
 * Shared by both RPC parity checks (M2c moved it here from `syncRpcParity.test.ts`) because
 * each of them sweeps a function body for the columns it names and compares them against the
 * schema migration. Two copies would be two answers to "what does this body reference", and
 * the copy that quietly returned fewer would leave its sweep green — which is why both callers
 * also floor the number of references they checked.
 */
export function qualifiedReferences(text: string, qualifier: string): string[] {
  const pattern = new RegExp(`\\b${qualifier}\\.([a-z_][a-z0-9_]*)`, 'g');
  return [...text.matchAll(pattern)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

/**
 * JSON keys read out of a raw payload row, as `payload->>'key'` or `payload->'key'`. Both arrows,
 * because #31's jsonb sets are read with `->` (which keeps them jsonb), and a reader that knew
 * only `->>` would skip exactly those keys.
 */
export function payloadKeys(text: string): string[] {
  return [...text.matchAll(/->>?'([a-z_][a-z0-9_]*)'/g)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

/**
 * The same text with every `'…'` literal emptied, so an assertion about SQL *syntax* cannot be
 * fooled by SQL *data*. The case it exists for: `raise exception 'no site %', p_id` puts a bare
 * `%` in a body that must not contain a bare `%` operator, and `'active'` puts a status value in
 * a body being searched for column names.
 */
export function withoutLiterals(text: string): string {
  return text.replace(/'(?:[^']|'')*'/g, "''");
}

/**
 * The statements of a plpgsql body, split on `;` outside literals and whitespace-collapsed.
 *
 * Shared by both RPC parity checks (M2q moved it here from `catalogueRpcParity.test.ts`, when
 * `syncRpcParity` came to need the same split to say **where** in `push_changes` something
 * happens — which statement writes, and which of two runs first). Two copies would be two
 * answers to "what are the statements of this body", and a copy that quietly returned fewer
 * would leave an ordering assertion passing over statements it never saw.
 */
export function statementsOf(body: string): string[] {
  return withoutLiterals(body)
    .split(';')
    .map((statement) => statement.replace(/\s+/g, ' ').trim())
    .filter((statement) => statement !== '');
}

export interface ParsedRead {
  /** The table read from, or `upserted` for the CTE that `push_changes` renders. */
  readonly source: string;
  /** The name a rendered row goes by. */
  readonly alias: string;
  /** What each row is rendered by: the `jsonb_agg(...)` argument, without its `order by`. */
  readonly render: string;
  /** The name the filter knows the row by: the page's inner select, or the read's own alias. */
  readonly whereAlias: string;
  /** The `where` clause, or `''` where there is none. */
  readonly where: string;
}

/**
 * The two shapes an RPC is allowed to turn rows into a payload with:
 *
 *   select coalesce(jsonb_agg(<render>), '[]'::jsonb) into v_rows from upserted as <alias>;
 *
 * which is how `push_changes` renders what it just wrote, and, since the pulls answer in pages (#76):
 *
 *   select coalesce(jsonb_agg(<render> order by <alias>.updated_at, <alias>.id), '[]'::jsonb),
 *          max(<alias>.updated_at)
 *     into v_rows, v_last
 *     from (select t.* from public.<table> as t
 *            where <condition>
 *            order by t.updated_at, t.id
 *            limit v_left) as <alias>;
 *
 * Read as data so the assertions can be about *what is rendered* and *what is filtered*,
 * rather than about whether some substring happens to appear somewhere in the file. The page's
 * order and its limit are in the shape itself: a read that orders or limits any other way — and so
 * could skip a row between two pages — is simply not found, which is why the tests also count these
 * against the number of tables rather than sampling them.
 */
export function parseReads(body: string): ParsedRead[] {
  const PUSHED =
    /select coalesce\(jsonb_agg\(([^;]+?)\), '\[\]'::jsonb\) into v_rows from upserted as ([a-z_][a-z0-9_]*);/gi;
  const PAGED =
    /select coalesce\(jsonb_agg\(([^;]+?) order by ([a-z_][a-z0-9_]*)\.updated_at, \2\.id\), '\[\]'::jsonb\), max\(\2\.updated_at\) into v_rows, v_last from \(\s*select t\.\* from public\.([a-z_][a-z0-9_]*) as t where ([^;]+?) order by t\.updated_at, t\.id limit v_left\s*\) as \2;/gi;

  const found: { readonly at: number; readonly read: ParsedRead }[] = [];
  for (const match of body.matchAll(PUSHED)) {
    const [, render, alias] = match;
    if (render === undefined || alias === undefined) throw new Error('Unreadable row rendering');
    found.push({ at: match.index, read: { source: 'upserted', alias, render: render.trim(), whereAlias: alias, where: '' } });
  }
  for (const match of body.matchAll(PAGED)) {
    const [, render, alias, source, where] = match;
    if (render === undefined || alias === undefined || source === undefined || where === undefined) {
      throw new Error('Unreadable page');
    }
    found.push({ at: match.index, read: { source, alias, render: render.trim(), whereAlias: 't', where: where.trim() } });
  }
  return found.sort((one, other) => one.at - other.at).map(({ read }) => read);
}
