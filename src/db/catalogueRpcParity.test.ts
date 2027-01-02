import { PLACE_FIELDS, SUGGESTIBLE_WIRE_NAMES, sameValue } from '../domain/suggestion';
import {
  matchParen,
  parseFunctionSql,
  qualifiedReferences,
  readMigrationFile,
  readMigrations,
  splitTopLevel,
  statementsOf,
  withoutLiterals,
  type ParsedFunction,
} from '../testing/migrationSql';

/**
 * DESIGN.md §5's four remaining RPCs, in `supabase/migrations/20260902090500_catalogue_rpcs.sql`,
 * against the schema they run on. **None of it has ever been executed** — the credentials that
 * could run it must not exist in this public repository — so this file is what stands in for a
 * server, exactly as `syncRpcParity.test.ts` does for §7.
 *
 * The three guarantees worth the most of this file, because each fails in silence:
 *
 *   1. **`delete_account` leaves the community catalogue standing.** §5: rows are never
 *      hard-deleted, because other divers' dives carry `site_id` references to them. This one
 *      is unrecoverable when it goes wrong — a site row that vanishes takes its pin, its
 *      defaults and everyone's map marker with it, and no backup of one user's deletion exists.
 *   2. **`delete_account` removes everything personal.** The other direction of the same
 *      function, and §8 makes it a hard App Store requirement rather than a nicety. It fires
 *      through the schema's own foreign keys, so the two halves of the check live in two files:
 *      the DML shape here, and the cascade/set-null classification in `schemaParity.test.ts`.
 *   3. **The catalogue functions do not widen M2a's RLS decision.** A `security definer`
 *      function over a table with RLS runs as its owner and RLS does not apply — which is
 *      precisely how "the catalogue is readable by signed-in users" quietly becomes "the
 *      catalogue is readable by anyone who can call this". M2a decided that the other way on
 *      the reasoning that closing it after a scrape is impossible.
 *
 * ── What this proves, and what it does not ────────────────────────────────────────────────
 *
 * It proves that these functions and `20260902090100_schema.sql` agree about the same rows,
 * read from their own sources: the column references come out of the function bodies, the
 * columns they are checked against come out of the schema migration, and neither is derived
 * from the other.
 *
 * It does not prove the SQL runs. No name is resolved against a live catalogue, no privilege
 * is checked, and no RLS interaction is validated. Grammar was checked separately with
 * libpg_query in three layers — outer statements, `language sql` bodies, and every SQL
 * fragment inside the plpgsql ones (scratchpad only, no repo dependency; see the M2c report).
 * Grammar is not semantics: it parses `delete from public.dive_sites` as happily as it parses
 * the statement that belongs there, which is the list below's whole reason for existing.
 */

const CATALOGUE_FILE = '20260902090500_catalogue_rpcs.sql';
const SYNC_FILE = '20260902090300_sync_rpcs.sql';
const SCHEMA_FILE = '20260902090100_schema.sql';
const REVIEW_FILE = '20260902090900_review.sql';
const VERSIONS_FILE = '20260902091000_place_versions.sql';
const MODERATION_FILE = '20260902091100_moderation.sql';
const EXTENSIONS_FILE = '20260902090000_extensions.sql';

const rpc = parseFunctionSql(readMigrationFile(CATALOGUE_FILE));
const sync = parseFunctionSql(readMigrationFile(SYNC_FILE));
const review = parseFunctionSql(readMigrationFile(REVIEW_FILE));
// File 11's function names only: its `place_value_equal` holds an E'' literal this reader is not
// taught, and the names are all the sweep below needs of it.
const versionFunctions = [...readMigrationFile(VERSIONS_FILE).matchAll(/^create or replace function public\.([a-z_]+)\(/gm)].map(
  (match) => match[1] as string,
);
const schema = readMigrations();

function fn(name: string): ParsedFunction {
  const found = rpc.functions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No function ${name} in ${CATALOGUE_FILE}`);
  return found;
}

const nameFold = fn('public.name_fold');
const floor = fn('public.name_match_floor');
const foldedNames = fn('public.folded_names');
const altNamesFold = fn('public.alt_names_fold');
const altNameSimilarity = fn('public.alt_name_similarity');
const bestAltName = fn('public.best_alt_name');
const search = fn('public.search_sites');
const searchCenters = fn('public.search_centers');
const similar = fn('public.similar_sites');
const suggest = fn('public.suggest_site_edit');
const suggestCentre = fn('public.suggest_center_edit');
const suggestible = fn('public.suggestible_fields');
const deleteAccount = fn('public.delete_account');

/**
 * The three that read the community catalogue, and therefore carry guarantee 3 — each with
 * the table it reads, the alias it reads it under, and the id its ranking CTE carries.
 *
 * Written as a table rather than as three near-identical assertions because M2j added a
 * centre-shaped copy of a site-shaped function: the useful checks are the ones that say
 * "each of these does X to ITS OWN row", and a sweep hard-coded to `s` and `dive_sites`
 * would have passed `search_centers` without ever looking at it.
 */
const CATALOGUE_SOURCES = [
  { fn: search, table: 'dive_sites', alias: 's', cteKey: 'site_id' },
  { fn: searchCenters, table: 'dive_centers', alias: 'c', cteKey: 'center_id' },
  { fn: similar, table: 'dive_sites', alias: 's', cteKey: 'site_id' },
] as const;

const CATALOGUE_READS: readonly ParsedFunction[] = CATALOGUE_SOURCES.map((source) => source.fn);

function schemaColumns(table: string): string[] {
  const found = schema.tables.find((candidate) => candidate.name === table);
  if (!found) throw new Error(`No create table for "${table}" in the schema migration`);
  return found.columns.map((column) => column.name);
}

/**
 * Which tables an account deletion severs rather than removes, **read out of the schema** —
 * the columns whose `auth.users` reference is `on delete set null`. `schemaParity.test.ts`
 * classifies every such column deliberately, with a reason; this reads the result of that
 * classification so the two files cannot disagree about which rows must survive.
 */
const COMMUNITY_TABLES = schema.tables
  .filter((table) =>
    table.columns.some(
      (column) =>
        /references auth\.users\b/.test(column.definition) && /on delete set null/.test(column.definition),
    ),
  )
  .map((table) => table.name)
  .sort();

// ──────────────────────────────────────────────────────────────────────────────────────
// What each alias in each body is, so that a column sweep can be exact rather than a guess.
// Declared per function, and exhaustive: an alias that appears in a body and is on neither
// list fails, which is what stops the sweep quietly ignoring a table it does not know.
// ──────────────────────────────────────────────────────────────────────────────────────

const TABLE_ALIASES: Record<string, Record<string, string>> = {
  'public.name_fold': {},
  'public.name_match_floor': {},
  'public.folded_names': {},
  'public.alt_names_fold': {},
  'public.alt_name_similarity': {},
  'public.best_alt_name': {},
  'public.search_sites': { s: 'dive_sites' },
  'public.search_centers': { c: 'dive_centers' },
  'public.similar_sites': { s: 'dive_sites' },
  'public.suggest_site_edit': { s: 'dive_sites' },
  'public.suggest_center_edit': { c: 'dive_centers' },
  'public.suggestible_fields': {},
  'public.delete_account': { s: 'dive_sites', c: 'dive_centers' },
};

const OTHER_ALIASES: Record<string, Record<string, string>> = {
  'public.name_fold': {},
  'public.name_match_floor': {},
  'public.folded_names': {},
  'public.alt_names_fold': {},
  'public.alt_name_similarity': {},
  'public.best_alt_name': {},
  'public.search_sites': {
    m: 'the `matches` CTE, whose columns are site_id/score/distance_m — a ranking, not a row.',
  },
  'public.search_centers': {
    m: 'the `matches` CTE, as in search_sites, keyed center_id rather than site_id.',
  },
  'public.similar_sites': {
    m: 'the `matches` CTE, as in search_sites, with through_other_name beside the score — still a ranking, not a row.',
    scores: 'the three scores of one row, taken once in a `cross join lateral` so the rank and ' +
      '`matched_name` are read off the same numbers — no table.',
  },
  'public.suggest_site_edit': {
    k: '`jsonb_object_keys(v_fields) as k(key)` — the payload\'s own keys, checked against the ' +
      'allow-list rather than against a table.',
  },
  'public.suggest_center_edit': {
    k: '`jsonb_object_keys(v_fields) as k(key)`, as in suggest_site_edit — the payload\'s own keys.',
  },
  'public.suggestible_fields': {},
  'public.delete_account': {
    u: '`auth.users`, Supabase\'s own table. Its columns are not in these migrations and this ' +
      'repository must never assume more about it than `id`.',
  },
};

/** Schemas, as opposed to row aliases. Their names are checked by their own test below. */
const SCHEMA_QUALIFIERS = ['public', 'auth', 'extensions', 'pg_catalog', 'moderation'];

/** Every `<qualifier>.<name>` in a body, literals emptied first so data cannot look like code. */
function qualifiers(body: string): string[] {
  return [...withoutLiterals(body).matchAll(/\b([a-z_][a-z0-9_]*)\.[a-z_][a-z0-9_]*/g)].flatMap(
    (match) => (match[1] === undefined ? [] : [match[1]]),
  );
}

/**
 * PostGIS and pg_trgm names used here. Under `set search_path = ''` an unqualified one cannot
 * resolve at all, so this list is what the "everything is schema-qualified" sweep is over.
 */
const EXTENSION_FUNCTIONS = [
  'unaccent',
  'similarity',
  'st_setsrid',
  'st_makepoint',
  'st_dwithin',
  'st_distance',
];

/**
 * Which extension each `extensions.` name comes from — **types included** — checked in both
 * directions against the extensions migration and against this file's own bodies.
 *
 * It exists because a mutation survived without it: deleting `create extension … unaccent`
 * from file 1 left every assertion here green while `public.name_fold` went on calling a
 * function nothing installs. That failure is loud when the file is pasted, but it is loud on
 * the one server nobody working here can reach, which is the worst place to find it — and it
 * is the exact shape §5's "unaccent is not installed" gap had before this task.
 */
const PROVIDED_BY: Record<string, string> = {
  unaccent: 'unaccent',
  similarity: 'pg_trgm',
  st_setsrid: 'postgis',
  st_makepoint: 'postgis',
  st_dwithin: 'postgis',
  st_distance: 'postgis',
  geography: 'postgis',
};

// ──────────────────────────────────────────────────────────────────────────────────────

describe('§5\'s six RPCs, and which of them run as whom', () => {
  it('defines the four §5 names this file owns, and no undeclared extra', () => {
    // §5 lists exactly six RPCs. Four are here; `push_changes` and `pull_changes` are file 4's.
    // Asserting the whole set means a fifth function added to this file has to be named on
    // purpose — and `name_match_floor` is exactly such a deliberate addition (§4.1: the fuzzy
    // cut-off is a rule with two readers, so it gets one owner).
    //
    // M2j adds two more, and each is a deliberate entry rather than a drive-by: `name_fold`
    // for the same §4.1 reason the floor is here (§10's accent rule has two readers and must
    // have one owner), and `search_centers` because §2.3 promises live search for "a site or
    // center" while §5's list named only the first — a gap M2c recorded in §5 and this task
    // closes.
    //
    // #31 adds three, for the reason `name_fold` is here: a site's other names are read by an
    // index and by search (and, from Task 5, by the duplicate check), so how a list of names is
    // folded, joined for the index, and scored has one owner each rather than a copy per reader.
    // And a fourth, `best_alt_name`, for the owner's call of 2026-11-17: which of a site's other
    // names the duplicate check came near through, so the page can say so.
    expect(rpc.functions.map((declared) => declared.name).sort()).toEqual([
      'public.alt_name_similarity',
      'public.alt_names_fold',
      'public.best_alt_name',
      'public.delete_account',
      'public.folded_names',
      'public.name_fold',
      'public.name_match_floor',
      'public.search_centers',
      'public.search_sites',
      'public.similar_sites',
      'public.suggest_center_edit',
      'public.suggest_site_edit',
      'public.suggestible_fields',
    ]);

    const defined = [...rpc.functions, ...sync.functions].map((declared) =>
      declared.name.replace(/^public\./, ''),
    );
    const DESIGN_5 = [
      'delete_account',
      'pull_changes',
      'push_changes',
      'search_sites',
      'similar_sites',
      'suggest_site_edit',
    ];
    expect(DESIGN_5.filter((name) => !defined.includes(name))).toEqual([]);
  });

  it('reads the catalogue as the CALLER, so M2a\'s RLS decision still decides (§5)', () => {
    // THE guarantee of this file's third kind. `dive_sites` is readable by signed-in users and
    // by nobody else (file 3); a `security definer` function over it runs as its owner, RLS
    // does not apply, and the catalogue is then readable by anyone who can call the function —
    // which is the decision M2a deliberately took the other way, on the grounds that opening it
    // later is two statements and closing it after a scrape is not possible at all.
    for (const declared of [...CATALOGUE_READS, suggestible, floor, nameFold, foldedNames, altNamesFold, altNameSimilarity, bestAltName]) {
      expect(`${declared.name}: ${declared.attributes}`).toContain('security invoker');
      expect(`${declared.name}: ${declared.attributes}`).not.toContain('security definer');
    }
    expect(CATALOGUE_READS.length).toBe(3);

    // And three exceptions, stated from both ends so neither a lost `definer` there nor a stray
    // one anywhere else can pass: `delete_account`, and since #54 the two suggest functions, because
    // no client role may write the suggestion tables (the owner's call of 2026-12-07). What keeps
    // them from widening file 3 is asserted in the suggest block below.
    for (const declared of [suggest, suggestCentre, deleteAccount]) {
      expect(`${declared.name}: ${declared.attributes}`).toContain('security definer');
    }
    expect(
      rpc.functions
        .filter((declared) => declared.attributes.includes('security definer'))
        .map((declared) => declared.name),
    ).toEqual(['public.suggest_site_edit', 'public.suggest_center_edit', 'public.delete_account']);

    // Supabase's own linter calls a mutable search_path on a function a defect, and it matters
    // most on the definer: with an empty path there is no schema left for a shadowing function
    // to be planted in and then run with the owner's privileges.
    for (const declared of rpc.functions) {
      expect(`${declared.name}: ${declared.attributes}`).toContain("set search_path = ''");
    }
  });

  it('revokes execute from public, anon and authenticated, and grants anon the catalogue reads and nothing else (§5, #28, #60)', () => {
    // A new function is executable by PUBLIC, and on Supabase by `anon` and `authenticated` by name
    // (#60) — `anon` being the role the publishable key inside a downloadable app authenticates as. Since #28 a guest searches the catalogue and
    // gets *Did you mean …?*, so `anon` is granted — by name, never through PUBLIC — the three
    // catalogue reads and the six helpers they call as the invoker. It matters twice over that it
    // is granted nothing else: `anon` reaching `delete_account` would be an anonymous caller
    // reaching a `security definer` function, and `anon` reaching `suggest_site_edit` would be an
    // unauthenticated writer into a queue a human reads. The signature is derived from each
    // declaration, so a renamed argument type cannot leave a grant pointing at a function that no
    // longer exists.
    const statements = rpc.statements.map((statement) => statement.toLowerCase());

    for (const declared of rpc.functions) {
      const types = splitTopLevel(declared.args)
        .map((arg) => arg.replace(/\s+default\s+.*$/i, '').trim().split(/\s+/).slice(1).join(' '))
        .join(', ');
      const signature = `${declared.name}(${types})`;
      const to = GUEST_CALLABLE.includes(declared.name) ? 'anon, authenticated' : 'authenticated';
      // By name from every client role, then granted back: Supabase's default privileges give both
      // EXECUTE on a new function, which `from public` alone does not remove (#60).
      expect(statements).toContain(`revoke all on function ${signature} from public, anon, authenticated`);
      expect(statements).toContain(`grant execute on function ${signature} to ${to}`);
    }

    const grants = statements.filter((statement) => statement.startsWith('grant '));
    expect(grants.length).toBe(rpc.functions.length);
    expect(
      grants
        .filter((statement) => /\banon\b/.test(statement))
        .map((statement) => /function (\S+)\(/.exec(statement)?.[1])
        .sort(),
    ).toEqual([...GUEST_CALLABLE].sort());
    expect(GUEST_CALLABLE).not.toContain('public.suggest_site_edit');
    expect(GUEST_CALLABLE).not.toContain('public.suggest_center_edit');
    expect(GUEST_CALLABLE).not.toContain('public.suggestible_fields');
    expect(GUEST_CALLABLE).not.toContain('public.delete_account');
  });

  it('answers a guest from the three catalogue reads, and refuses one everywhere else (§1, §5, #28)', () => {
    // A guest reads the catalogue (#28): the three reads ask for no session, and what they return
    // is decided by file 3's policies — the guest ones as much as the signed-in ones.
    for (const declared of CATALOGUE_READS) {
      expect(`${declared.name}: ${declared.body}`).not.toContain('auth.uid()');
      expect(`${declared.name}: ${declared.body}`).not.toContain('28000');
    }
    // A suggestion and an account deletion still need an account, and refuse loudly without one.
    for (const declared of [suggest, suggestCentre, deleteAccount]) {
      expect(`${declared.name}: ${declared.body}`).toMatch(/if v_uid is null then raise exception/);
      expect(declared.body).toMatch(/v_uid uuid := \(select auth\.uid\(\)\)/);
    }
  });
});

/**
 * **What file 6 lets a guest call** (#28): the three catalogue reads and every helper they call as
 * the invoker, which needs EXECUTE of its own.
 */
const GUEST_CALLABLE = [
  'public.name_fold',
  'public.folded_names',
  'public.alt_names_fold',
  'public.alt_name_similarity',
  'public.best_alt_name',
  'public.name_match_floor',
  'public.search_sites',
  'public.search_centers',
  'public.similar_sites',
];

describe('delete_account — what goes, what stays (DESIGN.md §5, §8)', () => {
  it('names no account but the caller\'s own', () => {
    // The single strongest defence available: there is no parameter to pass somebody else's id
    // through. A `p_user_id uuid` here would be one forged request away from deleting another
    // diver's logbook, and this function runs as its owner with no RLS underneath it.
    expect(deleteAccount.args).toBe('');
    expect(deleteAccount.body).toMatch(/v_uid uuid := \(select auth\.uid\(\)\)/);
  });

  it('writes exactly once, and what it writes is the auth user (§8)', () => {
    // §8 makes in-app deletion a hard App Store requirement, and the email address in
    // `auth.users` is the whole of what §8 calls PII. Deleting the diver's rows but leaving the
    // account would be the one thing that is not account deletion.
    //
    // ONE statement, because everything else follows from the schema's foreign keys rather than
    // from a list here (§4.1). A second copy of that policy in this function is the copy that
    // would drift, and it would drift while running as its owner.
    const dml = statementsOf(deleteAccount.body).filter((statement) =>
      /^(insert|update|delete)\b/.test(statement),
    );
    expect(dml).toEqual(['delete from auth.users as u where u.id = v_uid']);
  });

  it('erases, after the delete, the places nobody else saw, and counts the rest as kept (#54, pick B)', () => {
    // A place never shared, taken back or rejected goes with the account; one shared — public, or
    // still in review — stays and is counted. One its creator deleted while it waited is not in
    // review, whatever its status says (R10), so it goes. The two conditions are each other's complement, so a
    // place is either counted or erased, never both and never neither. The erase is file 10's own
    // (`erase_place`, which refuses a place that still has a creator), so it runs after the delete
    // has severed `created_by`, over ids collected before it, while `created_by` still said whose.
    const statements = statementsOf(deleteAccount.body);
    const deleteIndex = statements.indexOf('delete from auth.users as u where u.id = v_uid');
    for (const [table, alias, list] of [
      ['dive_sites', 's', 'v_erased_sites'],
      ['dive_centers', 'c', 'v_erased_centers'],
    ] as const) {
      const kept =
        `from public.${table} as ${alias} where ${alias}.created_by = v_uid ` +
        `and (${alias}.approved_at is not null or (${alias}.status = '' and ${alias}.deleted_at is null))`;
      const erased =
        `select coalesce(array_agg(${alias}.id), ''::uuid[]) into ${list} from public.${table} as ${alias} ` +
        `where ${alias}.created_by = v_uid and ${alias}.approved_at is null and (${alias}.status <> '' or ${alias}.deleted_at is not null)`;
      expect(statements.filter((statement) => statement.endsWith(kept))).toHaveLength(1);
      expect(statements.indexOf(erased)).toBeGreaterThan(-1);
      expect(statements.indexOf(erased)).toBeLessThan(deleteIndex);
      const erase = statements.findIndex((statement) => statement === `foreach v_id in array ${list} loop perform public.erase_place('', v_id)`);
      expect(erase).toBeGreaterThan(deleteIndex);
    }
    expect(deleteAccount.body).toContain("perform public.erase_place('site', v_id);");
    expect(deleteAccount.body).toContain("perform public.erase_place('centre', v_id);");
    expect(deleteAccount.body.match(/s\.status = 'pending'|s\.status <> 'pending'/g)).toHaveLength(2);
    expect(deleteAccount.body.match(/c\.status = 'pending'|c\.status <> 'pending'/g)).toHaveLength(2);
  });

  it('destroys no community row — the failure that cannot be undone (§5)', () => {
    // §5: "rows are never hard-deleted". Other divers' dives carry `site_id` references, and
    // §6's name snapshot softens that without removing it: a deleted site takes its pin, its
    // defaults and everyone's map marker with it. The tables are read from the schema — they
    // are the ones whose `auth.users` reference is `on delete set null` (#57's `reports` too: it stays, its reporter nulled) — so this cannot pass
    // by checking a table that no longer needs checking.
    expect(COMMUNITY_TABLES).toEqual(['center_edits', 'dive_centers', 'dive_sites', 'reports', 'site_edits']);

    const statements = statementsOf(deleteAccount.body);
    const dml = statements.filter((statement) => /^(insert|update|delete|truncate)\b/.test(statement));
    expect(dml.length).toBeGreaterThan(0);
    for (const table of COMMUNITY_TABLES) {
      expect(dml.filter((statement) => statement.includes(table))).toEqual([]);
    }
    // And the whole file, not only this function: nothing here hard-deletes a community row.
    expect(
      rpc.functions.flatMap((declared) =>
        statementsOf(declared.body).filter(
          (statement) =>
            /^delete\b/.test(statement) && COMMUNITY_TABLES.some((table) => statement.includes(table)),
        ),
      ),
    ).toEqual([]);
  });

  it('scopes every statement it runs to the caller, because RLS is not there to (§5)', () => {
    // A `security definer` function is the one place in this schema where a missing `where` is
    // not caught by a policy. The count that reports "3 sites you added stay in the catalogue"
    // would report the entire catalogue instead — and it is returned to the caller.
    const reads = statementsOf(deleteAccount.body).filter(
      (statement) => /\bfrom public\./.test(statement) || /^delete\b/.test(statement),
    );
    expect(reads.length).toBeGreaterThan(2);
    expect(reads.filter((statement) => !statement.includes('v_uid'))).toEqual([]);

    // Both counts are of the caller's own contributions, by the ownership column the community
    // tables actually use.
    expect(deleteAccount.body).toMatch(/from public\.dive_sites as s where s\.created_by = v_uid/);
    expect(deleteAccount.body).toMatch(/from public\.dive_centers as c where c\.created_by = v_uid/);
  });

  it('counts what it keeps before the delete, not after (§5)', () => {
    // `created_by` is null a moment later, so the same two counts run after the DELETE would
    // both answer zero — and the app would tell a departing diver their sites were gone.
    const statements = statementsOf(deleteAccount.body);
    const deleteIndex = statements.findIndex((statement) => /^delete\b/.test(statement));
    const countIndexes = statements
      .map((statement, index) => (/count\(\*\)/.test(statement) ? index : -1))
      .filter((index) => index !== -1);
    expect(countIndexes.length).toBe(2);
    expect(deleteIndex).toBeGreaterThan(-1);
    expect(countIndexes.filter((index) => index > deleteIndex)).toEqual([]);
  });
});

describe('search_sites and similar_sites (DESIGN.md §2.3, §5)', () => {
  it('hands back a row in pull_changes\' own shape, so the client has one writer (§4.1)', () => {
    // §2.3 makes live search a SUPPLEMENT to the device's own catalogue copy — "live search
    // adds anything newer when online" — so these rows have to merge into rows the device
    // already holds, by id. Rendering them with `public.sync_site` is what makes that free: the
    // same PostGIS point becomes the same latitude/longitude pair, and the same three
    // timestamps come back in §7's ISO-Z spelling, which the client's upsert compares as text.
    //
    // `sync_row` instead of `sync_site` would ship `location` as PostGIS' own WKB hex and no
    // coordinates at all — every pin missing, raising nothing. That is the mutation this kills.
    //
    // `search_centers` renders with `sync_site` too, and the name is not a slip: that function
    // is the one place a PostGIS point becomes §6's coordinate pair, and `pull_changes`
    // already calls it for `dive_centers` for exactly this reason. One writer per catalogue
    // row on the client, not one per source.
    for (const { fn: declared, table, alias, cteKey } of CATALOGUE_SOURCES) {
      expect(`${declared.name}: ${declared.body}`).toContain(
        `public.sync_site(to_jsonb(${alias}), ${alias}.location)`,
      );
      expect(declared.body).not.toMatch(/public\.sync_row\(to_jsonb\(/);
      // Rendered from the table row itself rather than from the ranking CTE, so a score cannot
      // leak into a row the client is about to store as a catalogue entry.
      expect(`${declared.name}: ${declared.body}`).toContain(
        `join public.${table} as ${alias} on ${alias}.id = m.${cteKey}`,
      );
    }
  });

  it('offers only rows a diver could pick — the opposite of what a pull delivers (§5, §7)', () => {
    // The contrast is deliberate and both halves matter. `pull_changes` sends tombstoned,
    // `merged` and `hidden` rows because the device has to be TOLD about them. A search offers
    // something to choose, so offering a merged duplicate would re-create the duplicate an
    // admin has just merged away — and offering a tombstoned site would resurrect it.
    //
    // A place in review or kept private is offered too (#54): file 3's SELECT policy already
    // narrows it to its creator, whose own place has to be found, and has to count in their own
    // duplicate check. So the filter names the three statuses a place can be picked in.
    for (const { fn: declared, alias } of CATALOGUE_SOURCES) {
      expect(`${declared.name}: ${declared.body}`).toContain(`${alias}.deleted_at is null`);
      expect(`${declared.name}: ${declared.body}`).toContain(`${alias}.status in ('active', 'pending', 'private')`);
      expect(`${declared.name}: ${declared.body}`).not.toContain(`${alias}.status = 'active'`);
    }
    // The site a suggestion names has to be one an admin can act on, for the same reason.
    // And a public one (#54): its creator edits a place in review, so a suggestion on it is no one's to read.
    for (const [declared, alias] of [[suggest, 's'], [suggestCentre, 'c']] as const) {
      expect(declared.body).toContain(`${alias}.status = 'active'`);
      expect(declared.body).toContain(`${alias}.deleted_at is null`);
      expect(declared.body).toContain(`${alias}.approved_at is not null`);
    }
  });

  it('writes the fuzzy cut-off exactly once, for both of its readers (§4.1)', () => {
    // The number decides two different things — which sites autocomplete offers, and which
    // count as possible duplicates — and one literal apart the two would disagree: a site
    // offered by search that the dedupe check then refuses to warn about. §4.1's defining
    // defect, in the two functions that would show it least.
    for (const declared of CATALOGUE_READS) {
      expect(`${declared.name}: ${declared.body}`).toContain('public.name_match_floor()');
      expect(withoutLiterals(declared.body)).not.toMatch(/>=\s*0?\.\d/);
    }
    expect([...floor.body.matchAll(/0\.\d+/g)].length).toBe(1);
    expect(floor.attributes).toContain('immutable');

    // **Still 0.3 after M2j's accent fold, which was a question rather than an omission.**
    // The number is pinned to pg_trgm's own `similarity_threshold` default, so the `%`
    // pre-filter and this file's contract agree by construction; a floor BELOW it would
    // promise rows the index has already refused to hand over. Folding removed the only
    // argument for lowering it — `Sarka`/`Šárka` scored 0.333 unfolded and scores 1.0 now —
    // so the literal is asserted rather than left to drift with the reasoning behind it.
    expect(floor.body).toContain('0.3');
  });

  it('writes pg_trgm\'s operator the only way an empty search_path can resolve it (§5)', () => {
    // M2a installed both extensions into the `extensions` schema, and these functions pin
    // `search_path` to nothing. A FUNCTION can be qualified outright; an OPERATOR resolves
    // through the search_path, so a bare `name % query` would not resolve at all. Writing it
    // the long way is also what lets M2a's GIN trigram indexes be used — `similarity(...) >=
    // floor` alone cannot use one, and would leave those indexes dead.
    // Swept over the WHOLE file rather than over the two functions that use the operator,
    // because the guarantee is about the file: no operator anywhere in it may resolve through
    // a search_path that is empty. That is also what makes `withoutLiterals` load-bearing —
    // `raise exception 'suggest_site_edit: % is not a fact…'` puts a `%` in a body that must
    // contain no bare one, and a stripper that stopped stripping would fail here rather than
    // leaving this assertion quietly true of nothing (mutation-found).
    //
    // #31 adds pg_trgm's word-similarity operator, `%>`, for a site's other names (the only one a
    // trigram index over the joined names can serve), written the same long way and counted apart:
    // once in `search_sites` and once in `similar_sites`, whose own other names add a second `%`
    // (a site's name against each of them).
    const whole = withoutLiterals(rpc.functions.map((declared) => declared.body).join('\n'));
    expect([...whole.matchAll(/operator\(extensions\.%\)/g)].length).toBe(4);
    expect([...whole.matchAll(/operator\(extensions\.%>\)/g)].length).toBe(2);
    expect(whole.replace(/operator\(extensions\.%>?\)/g, '')).not.toContain('%');

    // Every PostGIS and pg_trgm name is schema-qualified, everywhere in the file.
    for (const name of EXTENSION_FUNCTIONS) {
      expect(`${name}: ${whole}`).not.toMatch(new RegExp(`(?<!extensions\\.)\\b${name}\\(`));
    }
    expect(whole).toContain('extensions.similarity(');
    expect(whole).toContain('extensions.st_dwithin(');
  });

  it('calls only extension names that file 1 actually installs (§5)', () => {
    // Two-sided and exhaustive. Every `extensions.` name these bodies use has to be claimed
    // by an extension the first migration creates, and every claim has to be about a name
    // that is really used — so an extension dropped from file 1, or a function called from a
    // fourth extension nobody installed, fails here rather than when the file is pasted.
    const installed = readMigrationFile(EXTENSIONS_FILE).toLowerCase();
    const used = new Set(
      rpc.functions.flatMap((declared) =>
        qualifiedReferences(withoutLiterals(declared.body), 'extensions'),
      ),
    );

    expect([...used].sort()).toEqual(Object.keys(PROVIDED_BY).sort());
    // The function half of that set is the same list the qualification sweep above is over,
    // so neither list can grow without the other.
    expect(Object.keys(PROVIDED_BY).filter((name) => name !== 'geography').sort()).toEqual(
      [...EXTENSION_FUNCTIONS].sort(),
    );

    for (const [name, extension] of Object.entries(PROVIDED_BY)) {
      expect(`extensions.${name} needs ${extension}: ${installed}`).toContain(
        `create extension if not exists ${extension} with schema extensions`,
      );
    }
    // And `%` is pg_trgm's, written the long way above — the one name the sweep cannot see.
    expect(installed).toContain('create extension if not exists pg_trgm with schema extensions');
  });

  it('puts longitude on X and latitude on Y (§6)', () => {
    // The classic silent PostGIS bug, in the two functions that would show it as "no results
    // near me" rather than as an error. Asserted where each point is built, the same way
    // syncRpcParity asserts it for push_changes.
    const points = [...withoutLiterals(rpc.functions.map((f) => f.body).join('\n'))
      .matchAll(/st_makepoint\(([^)]*)\)/g)]
      .flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
    expect(points.length).toBe(3);
    for (const args of points) {
      const [x, y] = splitTopLevel(args);
      expect(x).toContain('longitude');
      expect(y).toContain('latitude');
    }
  });

  it('lets similar_sites exclude a row, so §5\'s two callers are one function', () => {
    // §5 asks for the fuzzy check twice: before a new site is saved (nothing to exclude), and
    // again when a site created offline has been pushed (the site now exists and would come
    // back as its own best duplicate). The argument has to exist from the first version —
    // `create or replace function` refuses a changed signature, so adding it later means
    // dropping and recreating the function in a migration of its own.
    expect(similar.args).toContain('p_exclude_id uuid default null');
    expect(similar.body).toContain('p_exclude_id is null or s.id <> p_exclude_id');

    // **And `push_changes` IS the second caller** (M2q). This assertion read
    // `expect(readMigrationFile(SYNC_FILE)).not.toContain('similar_sites')` until file 7 gave
    // a suspicion somewhere to live: with nowhere to write the answer, M2c's reading was that
    // the client would call this after a successful push. §5's sentence is "when a site
    // created offline is **pushed**, the server reruns the fuzzy check", and only the server
    // can tell an arrival from a retry — so the call is in push, and the argument this test
    // exists for is what makes that safe. Asserted from this end as well as from file 4's,
    // because the two halves are in different files and only one of them is about to change.
    const pushFile = readMigrationFile(SYNC_FILE);
    expect(pushFile).toContain('public.similar_sites(');
    expect(pushFile).toContain('p_exclude_id => arrived.id');
    // #31: and with the arriving site's other names, so the recheck runs both ways as the
    // pre-save check does — a site pushed as *Stone Gate* / *Kamena vrata* meets *Kamena vrata*.
    expect(pushFile).toContain('p_alt_names => arrived.alt_names');
  });

  it('drops the old signature once, right before it creates the new one', () => {
    // #31 gives `similar_sites` the proposed site's other names, and `create or replace function`
    // refuses a changed signature — so the file drops the one it replaces and creates the new one,
    // in the same file, as supabase/README.md's *Re-running* says a signature change must. `if
    // exists` keeps a second paste a no-op; the order is what makes the first one work.
    expect(similar.args).toContain("p_alt_names jsonb default '[]'::jsonb");
    const OLD = 'public.similar_sites(text, double precision, double precision, double precision, uuid, integer)';
    const statements = rpc.statements.map((statement) => statement.toLowerCase());
    const drops = statements.filter((statement) => statement.startsWith('drop function'));
    // #54: the other drop is the old three-argument `suggest_site_edit`, replaced by the one that takes the phone's id.
    expect(drops).toEqual([
      `drop function if exists ${OLD}`,
      'drop function if exists public.suggest_site_edit(uuid, jsonb, text)',
    ]);
    const created = statements.findIndex((statement) =>
      statement.startsWith('create or replace function public.similar_sites('),
    );
    expect(created).toBeGreaterThan(0);
    expect(statements.indexOf(`drop function if exists ${OLD}`)).toBe(created - 1);
    // Nothing is granted on, or revoked from, a function that no longer exists.
    expect(statements.filter((statement) => /^(grant|revoke) /.test(statement) && statement.includes(OLD))).toEqual([]);
  });

  it('says beside each row which other name a match came through, off the rank\'s own scores', () => {
    // The owner's call (2026-11-17): *Kamena vrat* finds *Stone Gate* through its other name
    // *Kamena vrata*, and the page asks *Did you mean “Stone Gate” (also called Kamena vrata)?*.
    // Only this side knows which name came near, so each row carries it — a KEY beside
    // `sync_site`'s rendering, not a column: the function still returns one jsonb, so its
    // signature is unchanged and nothing more is dropped (the test above pins the one drop).
    expect(similar.attributes).toMatch(/^returns jsonb /);
    expect(similar.body).toContain(
      "public.sync_site(to_jsonb(s), s.location) || jsonb_build_object('matched_name', " +
        'case when m.through_other_name then public.best_alt_name(s.alt_names, v_name) end)',
    );
    // A key that were a column would overwrite the row the client stores.
    expect(schemaColumns('dive_sites')).not.toContain('matched_name');

    // The rank and the answer are read off the same three scores, taken once: the site's name, its
    // other names, and its name against the proposed other names. An other name is reported only
    // when it beats both of the site's own-name scores outright — a tie is the site's own name,
    // which needs no "also called"; a site with no name at all is beaten by any other name.
    for (const score of [
      'extensions.similarity(public.name_fold(s.name), v_name) as by_name',
      'public.alt_name_similarity(s.alt_names, v_name) as by_other_name',
      '(select max(extensions.similarity(public.name_fold(s.name), mine)) from unnest(v_mine) as mine) as by_new_other_name',
      'greatest(scores.by_name, scores.by_other_name, scores.by_new_other_name)::double precision as score',
      'scores.by_other_name > coalesce(greatest(scores.by_name, scores.by_new_other_name), 0) as through_other_name',
    ]) {
      expect(similar.body).toContain(score);
    }
    // And the name is looked up for the rows handed back, not for every candidate the CTE ranks.
    const ranking = similar.body.slice(similar.body.indexOf('with matches'), similar.body.indexOf('select coalesce('));
    expect(ranking).toContain('through_other_name');
    expect(ranking).not.toContain('best_alt_name');
    expect(similar.body.split('public.best_alt_name(').length).toBe(2);
  });

  it('caps what one call can ask for, in both directions (§5)', () => {
    // A limit and a radius a client chooses are a cost the server pays. Neither is a secrecy
    // boundary — `pull_changes` hands a signed-in device the whole catalogue by design — so
    // these are clamps rather than refusals, and they are stated so a later "just pass it
    // through" is a deliberate act.
    for (const declared of CATALOGUE_READS) {
      expect(`${declared.name}: ${declared.body}`).toMatch(
        /v_limit integer := least\(greatest\(coalesce\(p_limit/,
      );
      expect(`${declared.name}: ${declared.body}`).toMatch(
        /v_radius_m double precision := least\(greatest\(coalesce\(p_radius_m/,
      );
    }
    // An empty question gets an error rather than the catalogue.
    expect(search.body).toMatch(/if v_query is null and v_point is null then\s*raise exception/);
    expect(searchCenters.body).toMatch(/if v_query is null and v_point is null then\s*raise exception/);
    expect(similar.body).toMatch(/if v_name is null then\s*raise exception/);
  });
});

describe('the accent fold, on both sides and in the index (DESIGN.md §10, §2.3, §4.1)', () => {
  /** The `extensions.unaccent(...)` call inside `name_fold`, read as an argument list. */
  const unaccentArgs = (): string[] => {
    const call = 'extensions.unaccent(';
    const at = nameFold.body.indexOf(call);
    expect(at).toBeGreaterThan(-1);
    const open = at + call.length - 1;
    return splitTopLevel(nameFold.body.slice(open + 1, matchParen(nameFold.body, open)));
  };

  it('folds through an IMMUTABLE function, which is the only kind an index may call', () => {
    // Without this marking there is no expression index, and without the index every query
    // that folds is a sequential scan over the whole catalogue — which looks perfectly fine
    // on ten sites. That is the failure this file exists to catch: not wrong, just quietly
    // unusable at the size the community is supposed to reach.
    expect(nameFold.attributes).toContain('immutable');
    // #31's four are immutable for the same reason: `alt_names_fold` is an index expression and
    // the other three are what it, and the score beside it, are made of — and which name that is.
    expect(
      rpc.functions
        .filter((declared) => declared.attributes.includes('immutable'))
        .map((declared) => declared.name)
        .sort(),
    ).toEqual([
      'public.alt_name_similarity',
      'public.alt_names_fold',
      'public.best_alt_name',
      'public.folded_names',
      'public.name_fold',
      'public.name_match_floor',
      'public.suggestible_fields',
    ]);
    for (const declared of [foldedNames, altNamesFold, altNameSimilarity, bestAltName]) {
      expect(`${declared.name}: ${declared.attributes}`).toContain('parallel safe');
    }
  });

  it('names its dictionary outright, which is what makes that marking honest', () => {
    // `extensions.unaccent(text)` — the ONE-argument form — is STABLE precisely because it
    // resolves its dictionary through the `search_path` at call time, and the `search_path`
    // in this file is empty. Calling the two-argument form with the dictionary written out
    // leaves nothing to resolve, so the only thing that could change the result is somebody
    // editing `unaccent.rules` on the server's disk. Marking the one-argument form immutable
    // would be a lie the planner is entitled to believe — and unlike everything else this
    // file cannot verify, being wrong there would produce wrong ANSWERS, not an error.
    const args = unaccentArgs();
    expect(args).toHaveLength(2);
    expect(args[0]).toBe("'extensions.unaccent'::regdictionary");
  });

  it('normalises before it unaccents, and lowercases after (§10)', () => {
    // Each piece is here for a failure of its own, so each is asserted rather than the shape
    // as a whole. `normalize(..., nfc)`: `unaccent`'s rules are keyed on precomposed
    // characters, so a name that arrived decomposed — a paste out of macOS, some IMEs —
    // would be left completely unfolded and would sit in the catalogue looking identical to
    // a row that folds. `btrim`: the same trim the client's fold opens with, and what makes
    // `nullif(name_fold(p_query), '')` below the whole of "is this query empty". `lower`
    // outermost: the rule table maps `Æ` to `AE`, and a fold that returned an uppercase
    // letter would not match a lowercased query.
    const args = unaccentArgs();
    expect(args[1]).toBe('normalize(btrim(p_text), nfc)');
    expect(nameFold.body).toMatch(/select\s+lower\(\s*extensions\.unaccent\(/);
  });

  const FOLDED_NAME_REFERENCES: Record<string, number> = {
    'public.search_sites': 3,
    'public.search_centers': 3,
    // Two in `scores` (the name against the name typed and against the other names typed) and two
    // in the filter's trigram operators; the filter's floor comparisons read `scores` (#31 review).
    'public.similar_sites': 4,
  };

  it('folds BOTH sides of every name comparison, in all three readers (§4.1)', () => {
    // §4.1's rule about `foldForMatching` stated in SQL: "a query folded one way and a value
    // folded another is a matcher that disagrees with itself." The half that would ship is
    // the query, because it is the string a developer is thinking about while they write the
    // line — so the VALUE side is swept exhaustively here rather than sampled.
    for (const { fn: declared, alias } of CATALOGUE_SOURCES) {
      // The query side, folded once where it is declared.
      expect(`${declared.name}: ${declared.body}`).toMatch(
        /v_(?:query|name) text := nullif\(public\.name_fold\(p_(?:query|name)\), ''\)/,
      );
      expect(declared.body).not.toContain('btrim(coalesce(p_');

      // The value side: every reference to the row's own name, with exactly one exemption —
      // `is not null`, which is a guard and not a comparison.
      //
      // The lookbehind is load-bearing and was found by this test failing: for the centre
      // function the alias is `c`, and a plain search for `c.name` also hits the `c.name` in
      // `public.name_fold` itself — every folded call would have been reported as an unfolded
      // reference. `\b` at the end is the same guard from the other side, against `name_fold`.
      const body = withoutLiterals(declared.body);
      const REFERENCE = new RegExp(String.raw`(?<![\w.])${alias}\.name\b`, 'g');
      const unfolded: string[] = [];
      let folded = 0;
      for (const match of body.matchAll(REFERENCE)) {
        const at = match.index;
        const before = body.slice(Math.max(0, at - 'public.name_fold('.length), at);
        const after = body.slice(at + match[0].length);
        if (before.endsWith('public.name_fold(')) {
          folded += 1;
          continue;
        }
        if (/^\s+is not null\b/.test(after)) continue;
        unfolded.push(`${declared.name}: ...${body.slice(Math.max(0, at - 40), at + 40)}...`);
      }
      expect(unfolded).toEqual([]);
      // A sweep that found nothing to sweep would pass for the wrong reason. Three folded
      // references in each search: the score, the `%` pre-filter and the floor comparison. Six in
      // `similar_sites` (#31): those three against the proposed name, and again against the
      // proposed site's other names.
      expect(`${declared.name} folded references: ${folded}`).toBe(
        `${declared.name} folded references: ${FOLDED_NAME_REFERENCES[declared.name]}`,
      );
    }
  });

  it('indexes the very expression the queries compare, derived from them (§5)', () => {
    // **A fold the query applies and the index does not is not a wrong answer, it is a
    // sequential scan** — no error, no missing row, nothing to notice until the catalogue is
    // large. So the expected index expression is BUILT from what each function actually
    // compares rather than written out here: change the fold in a body and this fails, change
    // it in the index and this fails, change both together and it passes, which is correct.
    const statements = rpc.statements.map((statement) => statement.toLowerCase());
    for (const { fn: declared, table, alias } of CATALOGUE_SOURCES) {
      const applied = `public.name_fold(${alias}.name)`;
      expect(`${declared.name}: ${declared.body}`).toContain(applied);
      // `(${alias}.` rather than `${alias}.`, for the reason the sweep above records: with
      // alias `c`, replacing the first `c.` rewrites `public.` and produces nonsense.
      const indexed = applied.replace(`(${alias}.`, '(');
      expect(statements).toContain(
        `create index if not exists ${table}_name_fold_trgm_idx ` +
          `on public.${table} using gin (${indexed} extensions.gin_trgm_ops)`,
      );
    }
  });

  it('folds every other name through one owner, in the index, in search and in the duplicate check', () => {
    // #31: a site's other names are a jsonb list read three times by `search_sites` — the score,
    // the `%>` pre-filter and the floor comparison — twice by `similar_sites` (the score in
    // `scores`, which its floor comparison reads, and the `%>` pre-filter), and once by the index. A list folded one way in the index and another in the query is
    // the name fold's silent failure again: no wrong answer, only a scan. So every read goes through
    // one of the helpers: the two that score go through `folded_names`, and only `folded_names`
    // folds a list — but for `best_alt_name`, which `similar_sites` asks once more, about the rows
    // it hands back, which name came near (the owner's call, 2026-11-17), and which is held to
    // `folded_names`' reading below.
    const OWNERS: Record<string, string> = {
      'public.search_sites': 'alt_name_similarity, alt_name_similarity, alt_names_fold',
      'public.similar_sites': 'alt_name_similarity, alt_names_fold, best_alt_name',
    };
    for (const declared of [search, similar]) {
      const body = withoutLiterals(declared.body);
      const owners: string[] = [];
      const strays: string[] = [];
      for (const match of body.matchAll(/(?<![\w.])s\.alt_names\b/g)) {
        const owner = /public\.(alt_names_fold|alt_name_similarity|best_alt_name)\($/.exec(body.slice(0, match.index))?.[1];
        if (owner === undefined) strays.push(`${declared.name}: ...${body.slice(Math.max(0, match.index - 40), match.index + 40)}...`);
        else owners.push(owner);
      }
      expect(strays).toEqual([]);
      expect(`${declared.name}: ${owners.sort().join(', ')}`).toBe(`${declared.name}: ${OWNERS[declared.name]}`);
    }
    // The proposed site's own other names, which `similar_sites` takes as a jsonb list too, are
    // folded by the same owner, which also reads anything that is not a list of strings as no names.
    expect(similar.body).toContain('public.folded_names(p_alt_names)');

    for (const declared of [altNamesFold, altNameSimilarity]) {
      expect(`${declared.name}: ${declared.body}`).toContain('public.folded_names(p_alt_names)');
      expect(`${declared.name}: ${declared.body}`).not.toContain('name_fold(');
    }
    expect(foldedNames.body).toContain('public.name_fold(');
    // A list from another client's build can be anything (#31's review focus 1). A non-array would
    // make `jsonb_array_elements` raise and fail every search that reached the row, and a number or
    // a `null` inside one is no name — the device's `alsoCalled` skips both, so the server does too.
    const NOT_A_LIST = "case when jsonb_typeof(p_names) = 'array' then p_names else '[]'::jsonb end";
    const NOT_A_STRING = "jsonb_typeof(value) = 'string'";
    const FOLD = "public.name_fold(value #>> '{}')";
    expect(foldedNames.body).toContain(NOT_A_LIST);
    expect(foldedNames.body).toContain(`where ${NOT_A_STRING}`);
    expect(foldedNames.body).toContain(`select ${FOLD} as folded`);
    expect(foldedNames.body).toContain("where folded <> ''");

    // `best_alt_name` has to hand back the name as written, which `folded_names` does not keep, so
    // it reads the list itself — and is held here to `folded_names`' reading, phrase for phrase:
    // the same guard for a value that is not a list, strings only, the same fold, blanks dropped.
    // Then it scores each name as `alt_name_similarity` scores the folds, so the name it names is
    // the one that score's best is; a tie goes to the name listed first. Trimmed, as stored.
    expect(bestAltName.body).toContain(NOT_A_LIST.replace(/p_names/g, 'p_alt_names'));
    expect(bestAltName.body).toContain(`and ${NOT_A_STRING}`);
    expect(bestAltName.body).toContain(`and ${FOLD} <> ''`);
    expect(altNameSimilarity.body).toContain('extensions.similarity(name, p_folded)');
    expect(bestAltName.body).toContain(`order by extensions.similarity(${FOLD}, p_folded) desc, ordinal`);
    expect(bestAltName.body).toContain('with ordinality as names(value, ordinal)');
    expect(bestAltName.body).toMatch(/^select btrim\(value #>> '\{\}'\)/);
    expect(bestAltName.body).toMatch(/limit 1;$/);
    // No query, no name — as `alt_name_similarity` answers null for one.
    expect(bestAltName.body).toContain('where p_folded is not null');

    // The index is over the very expression the pre-filter applies, derived from it exactly as the
    // name index is derived above.
    const applied = 'public.alt_names_fold(s.alt_names)';
    expect(search.body).toContain(`${applied} operator(extensions.%>) v_query`);
    expect(similar.body).toContain(`${applied} operator(extensions.%>) v_name`);
    expect(rpc.statements.map((statement) => statement.toLowerCase())).toContain(
      'create index if not exists dive_sites_alt_names_fold_trgm_idx ' +
        `on public.dive_sites using gin (${applied.replace('(s.', '(')} extensions.gin_trgm_ops)`,
    );
  });

  it('sets the word-similarity cut-off from the floor before it filters by it', () => {
    // `%>`'s own cut-off is the GUC `pg_trgm.word_similarity_threshold`, 0.6 by default — twice the
    // floor — so left alone the pre-filter would drop an other name the floor keeps, and *Stone*
    // would stop finding *Kamena vrata* online while still finding it offline. Set from the floor,
    // it cannot: word similarity against the joined names is never below similarity against one
    // of them. Set after the guards and before the query that reads it, and `true` (local), so it
    // ends with the call's transaction rather than staying on a pooled connection.
    const set = "perform set_config('pg_trgm.word_similarity_threshold', public.name_match_floor()::text, true)";
    // Both readers of `%>`: search, and since #31's two-way check the duplicate check.
    for (const declared of [search, similar]) {
      const at = declared.body.indexOf(set);
      expect(`${declared.name}: ${at > declared.body.lastIndexOf('raise exception')}`).toBe(`${declared.name}: true`);
      expect(`${declared.name}: ${at < declared.body.indexOf('with matches')}`).toBe(`${declared.name}: true`);
      expect(`${declared.name}: ${declared.body.split(set).length}`).toBe(`${declared.name}: 2`);
    }
  });

  it('drops the raw-name indexes it replaces, rather than leaving them to be maintained', () => {
    // After this file no query compares `name` itself, so the old pair would be written on
    // every insert and read by nothing. Dropping them is also what makes this file complete
    // on a project that has already had file 2 applied — the owner pastes files 1 and 6 and
    // needs no other change and no dropped table.
    const statements = rpc.statements.map((statement) => statement.toLowerCase());
    expect(statements.filter((statement) => statement.startsWith('drop index'))).toEqual([
      'drop index if exists public.dive_sites_name_trgm_idx',
      'drop index if exists public.dive_centers_name_trgm_idx',
    ]);
    // And file 2 no longer creates them, or a re-run of it would put them straight back.
    expect(readMigrationFile(SCHEMA_FILE)).not.toContain('gin (name extensions.gin_trgm_ops)');
  });

  it('answers §2.3\'s "a site or center" with one function shape, not two dialects', () => {
    // §2.3 covers sites and centres in one sentence and §5's RPC list named only the first,
    // so a device typing a centre online was answered from its own copy alone — correct
    // offline, and silently missing everything added since that device last pulled.
    //
    // Asserted as "identical to `search_sites` except for the table it reads", because the
    // real risk in a copied function is not that it is missing but that it quietly diverges:
    // a different clamp, a different default radius, a forgotten `security invoker`.
    expect(searchCenters.args).toBe(search.args);
    expect(searchCenters.attributes).toBe(search.attributes);
    expect(searchCenters.body).toContain('from public.dive_centers as c');
    expect(searchCenters.body).not.toContain('dive_sites');
    expect(search.body).not.toContain('dive_centers');
  });
});

describe('suggest_site_edit and the review queue (DESIGN.md §5)', () => {
  /** The allow-list, read out of the SQL rather than restated here. */
  const listOf = (kind: string): string[] =>
    splitTopLevel(
      new RegExp(`p_kind = '${kind}' then\\s*return array\\[([\\s\\S]*?)\\]`).exec(suggestible.body)?.[1] ?? '',
    ).map((entry) => entry.replace(/'/g, '').trim());
  const allowed = listOf('site');
  const allowedCentre = listOf('centre');

  /**
   * Everything a suggestion may NOT propose, with the reason each. Together with `allowed`
   * this has to account for every column of `dive_sites` — so a column added there later
   * lands on one list or the other by a deliberate edit, and cannot default into being
   * suggestible.
   */
  const REFUSED: Record<string, string> = {
    id: 'Identity. A suggestion proposes facts about a site, never which site it is.',
    location: '§6 puts the pair on the wire and the point in the database, so `latitude` and ' +
      '`longitude` are what a diver can actually propose; the geometry is composed server-side.',
    created_by: 'Ownership is never a client\'s to propose — it is what file 3\'s UPDATE policy trusts.',
    status: '§5 gives the merge queue to the admin. A suggestion an admin applies by reflex must ' +
      'not be able to hide a site or mark it merged; file 4 refuses the same two columns on push.',
    merged_into: 'As `status` — the other half of §5\'s admin merge, and meaningless without it.',
    created_at: 'Bookkeeping (§6), owned by the server.',
    updated_at: 'Bookkeeping (§6): §7 gives this stamp to push_changes alone.',
    deleted_at: 'A tombstone is §7\'s, not a fact about a site anyone would correct.',
    region_id: "#91: research and the admin set a place's region; a diver who doubts it says so in " +
      "the note. #54 decides whether a suggestion may propose one, with the form that would.",
    research: "#91: research's verdict on the place, the import's and the admin's to write.",
    notice: '#91: as `research` — whether a place is sensitive or diving there is prohibited.',
    source: "#93: where an imported place came from, the import's to write and never a diver's to propose.",
    pictures: '#267: rendered from `site_pictures`, each with its licence; a suggestion carries whole values and would write over the list.',
    approved_at: "#54: when the place went public, the review functions' and the status trigger's to stamp.",
    approved_via: "#54: how the place went public. As approved_at: the server's, never a diver's to propose.",
    rejected_at: "#54: when an admin turned the place down. The admin's alone, as `status`.",
    rejection_note: "#54: the admin's words to the creator. A suggestion must not be able to write them.",
    min_depth_m: '#91 adds the column and no form proposes it yet. #54 rewrites this function for ' +
      'its review queue and #93 for researched detail; the shallowest depth joins the allow-list ' +
      "there, beside `max_depth_m`, so this file stays out of #91's paste.",
  };

  it('may propose exactly the facts §5 names, and every column is accounted for', () => {
    // Two-sided and exact. An allow-list entry that is not a column of `dive_sites` (bar the
    // coordinate pair) would be a suggestion nobody could ever apply; a column on neither list
    // is one that quietly became suggestible when somebody added it.
    expect(allowed.length).toBeGreaterThan(5);
    expect([...allowed, ...Object.keys(REFUSED)].sort()).toEqual(
      [...schemaColumns('dive_sites'), 'latitude', 'longitude'].sort(),
    );
    expect(allowed.filter((key) => key in REFUSED)).toEqual([]);
    // Named outright as well as implied, because these three are the ones an applied
    // suggestion could do real damage with.
    expect(allowed.filter((key) => ['status', 'merged_into', 'created_by'].includes(key))).toEqual([]);
    expect(Object.values(REFUSED).filter((reason) => reason.trim().length < 20)).toEqual([]);

    // And the list is enforced rather than decorative.
    expect(suggest.body).toContain('where k.key <> all (v_allowed)');
    expect(suggest.body).toMatch(/if v_unknown is not null then\s*raise exception/);
    // One copy of each list: both functions read theirs from `suggestible_fields`.
    expect(suggest.body).toContain("v_allowed constant text[] := public.suggestible_fields('site')");
    expect(suggestCentre.body).toContain("v_allowed constant text[] := public.suggestible_fields('centre')");
    expect(suggestCentre.body).toContain('where k.key <> all (v_allowed)');
    expect(suggestible.body).toMatch(/raise exception[^;]*using errcode = '22023'/);
  });

  /** What a suggestion for a centre may not propose, with the reason; as REFUSED, for `dive_centers`. */
  const REFUSED_CENTRE: Record<string, string> = {
    id: 'Identity. A suggestion proposes facts about a centre, never which centre it is.',
    location: 'The pair `latitude`/`longitude` is on the wire; the geometry is composed server-side.',
    source: "#93: where an imported place came from, the import's and never a diver's to propose.",
    site_ids: '#196: rendered from `center_site_links`, one row a link; a suggestion carries whole values and would write over the list.',
    created_by: "Ownership is never a client's to propose.",
    status: "The admin's, as for a site: a suggestion must not hide or merge a centre.",
    merged_into: 'As `status`, the other half of the admin merge.',
    approved_at: "#54: when the place went public, the review functions' to stamp.",
    approved_via: "#54: how the place went public, the server's.",
    rejected_at: "#54: when an admin turned the place down, the admin's alone.",
    rejection_note: "#54: the admin's words to the creator, never a suggestion's to write.",
    created_at: 'Bookkeeping (§6), owned by the server.',
    updated_at: 'Bookkeeping (§6): the push alone stamps it.',
    deleted_at: "A tombstone is §7's, not a fact about a centre.",
  };

  it('may propose exactly the centre facts the push writes, and every column is accounted for', () => {
    expect(allowedCentre.length).toBeGreaterThan(5);
    expect([...allowedCentre, ...Object.keys(REFUSED_CENTRE)].sort()).toEqual(
      [...schemaColumns('dive_centers'), 'latitude', 'longitude'].sort(),
    );
    expect(allowedCentre.filter((key) => key in REFUSED_CENTRE)).toEqual([]);
    expect(Object.values(REFUSED_CENTRE).filter((reason) => reason.trim().length < 20)).toEqual([]);
  });

  it('answers the phone\'s id, files once, and follows a merge one hop (#54)', () => {
    for (const [declared, table, target] of [
      [suggest, 'site_edits', 'site_id'],
      [suggestCentre, 'center_edits', 'center_id'],
    ] as const) {
      expect(declared.args).toMatch(/^\s*p_id uuid,/);
      expect(declared.body).toContain(`insert into public.${table} (id, ${target}, suggested_by, fields, note)`);
      expect(declared.body).toContain('on conflict (id) do nothing');
      expect(declared.body).toContain("jsonb_build_object('id', p_id)");
      expect(declared.body).toContain('case when');
      expect(declared.body).toContain('merged_into');
      expect(declared.body).toMatch(/jsonb_typeof\(v_fields -> 'latitude'\) = 'null'/);
    }
  });

  it('lets a suggestion propose every fact #31 adds to a site', () => {
    // #31: every new site fact is suggestible, and #54's correction flow builds on this list.
    expect(
      ['site_types', 'suitable_for', 'alt_names', 'description', 'wreck_name', 'wreck_sunk_year', 'altitude_m'].filter(
        (fact) => !allowed.includes(fact),
      ),
    ).toEqual([]);
  });

  it('files a suggestion under its author and nobody else (§5)', () => {
    // The function runs as its owner and no policy checks the insert, so whose the suggestion is
    // is the caller, written out as `v_uid` rather than left to the column default. `origin` and
    // `status` are not named: a diver's suggestion is null and open, never the import's or applied.
    expect(suggest.body).toContain('insert into public.site_edits (id, site_id, suggested_by, fields, note)');
    expect(suggest.body).toContain('values (p_id, v_target, v_uid, v_fields, v_note)');
    expect(suggestCentre.body).toContain('values (p_id, v_target, v_uid, v_fields, v_note)');
  });

  it('runs as its owner without showing the caller a place file 3 hides (#54)', () => {
    // No client role writes the suggestion tables (file 5), so the suggest functions run as their
    // owner, past RLS. The place the phone named is looked up only where file 3's SELECT policy lets
    // a signed-in diver look, and the place filed on must be public now: a hidden place answers what
    // no place answers (23503). Both read from the policy's own text rather than restated.
    for (const [declared, table, alias, arg] of [
      [suggest, 'dive_sites', 's', 'p_site_id'],
      [suggestCentre, 'dive_centers', 'c', 'p_center_id'],
    ] as const) {
      const seen = new RegExp(
        `^create policy ${table}_select_signed_in on public\\.${table} for select to authenticated using \\((.*)\\)$`,
      ).exec(schema.statements.find((statement) => statement.startsWith(`create policy ${table}_select_signed_in `)) ?? '')?.[1];
      expect(seen).toBe('approved_at is not null or created_by = (select auth.uid())');
      expect(declared.body).toContain(
        `from public.${table} as ${alias} where ${alias}.id = ${arg} and (${alias}.approved_at is not null or ${alias}.created_by = v_uid);`,
      );
      expect(declared.body).toContain(
        `where ${alias}.id = v_target and ${alias}.approved_at is not null and ${alias}.status = 'active' and ${alias}.deleted_at is null`,
      );
      // It writes one row and nothing else.
      expect(statementsOf(declared.body).filter((statement) => /^(insert|update|delete)\b/.test(statement))).toHaveLength(1);
    }
  });

  it('takes a note or a field, and refuses neither-of-them (§1)', () => {
    // A diver who can only describe the problem must still be able to report it: §1's rule is
    // that the app never stands between a person and recording something. An empty suggestion
    // is the one thing an admin cannot act on at all.
    expect(suggest.body).toMatch(/if v_fields = '\{\}'::jsonb and v_note is null then\s*raise exception/);
    expect(suggest.body).toMatch(/if jsonb_typeof\(v_fields\) <> 'object' then\s*raise exception/);
  });

  it('keeps the queue readable by its author and by nobody else (§5, §9)', () => {
    // The decision M2c had to take because §6 never listed this table: the site's CREATOR does
    // not read suggestions on their site, although §5 gives them its facts. A suggestion
    // carries free text from an identified diver, and routing that to another diver is a
    // moderation surface — §9 defers exactly that class of feature. §5's v1 reviewer is the
    // admin in Studio, which connects as the table owner and needs no policy.
    //
    // Read from the migration text, so a policy loosened to `using (true)` fails here even
    // though every other assertion in this file would still pass.
    const policies = schema.statements.filter(
      (statement) => /^create policy\b/i.test(statement) && /public\.site_edits\b/.test(statement),
    );
    expect(policies).toEqual([
      'create policy site_edits_select_own on public.site_edits for select to authenticated ' +
        'using (suggested_by = (select auth.uid()))',
    ]);

    // A client may read its own rows and nothing more. It may not change one — resolution is the
    // admin's — or delete one, which is §5 and §7's rule everywhere else; and since #54 it may not
    // add one either: a suggestion arrives only through the suggest functions and file 10's
    // `file_late_edit`, which check it and file it as their owner (the owner's call of 2026-12-07).
    const grants = schema.statements.filter(
      (statement) => /^grant\b/i.test(statement) && /public\.site_edits\b/.test(statement),
    );
    expect(grants).toEqual(['grant select on table public.site_edits to authenticated']);

    // The centres' twin, the same policy and the same grant.
    const centrePolicies = schema.statements.filter(
      (statement) => /^create policy\b/i.test(statement) && /public\.center_edits\b/.test(statement),
    );
    expect(centrePolicies).toEqual([
      'create policy center_edits_select_own on public.center_edits for select to authenticated ' +
        'using (suggested_by = (select auth.uid()))',
    ]);
    expect(
      schema.statements.filter((statement) => /^grant\b/i.test(statement) && /public\.center_edits\b/.test(statement)),
    ).toEqual(['grant select on table public.center_edits to authenticated']);
  });
});

describe('the names these functions use exist (DESIGN.md §6)', () => {
  it('names no column, anywhere in this file, that the schema does not have', () => {
    const unknown: string[] = [];
    let checked = 0;

    for (const declared of rpc.functions) {
      const bound = TABLE_ALIASES[declared.name];
      const other = OTHER_ALIASES[declared.name];
      if (bound === undefined || other === undefined) {
        throw new Error(`No alias declaration for ${declared.name}`);
      }
      const body = withoutLiterals(declared.body);

      // Every alias in the body is either bound to a table or declared as something else.
      // Without this, an unbound alias would simply not be swept and its columns never checked.
      for (const qualifier of qualifiers(declared.body)) {
        if (SCHEMA_QUALIFIERS.includes(qualifier)) continue;
        if (qualifier in bound || qualifier in other) continue;
        unknown.push(`${declared.name}: undeclared alias "${qualifier}"`);
      }

      for (const [alias, table] of Object.entries(bound)) {
        const known = new Set([...schemaColumns(table), 'latitude', 'longitude']);
        for (const column of qualifiedReferences(body, alias)) {
          checked += 1;
          if (!known.has(column)) unknown.push(`${declared.name}: ${table}.${column}`);
        }
      }
    }

    expect(unknown).toEqual([]);
    // A sweep that finds nothing to sweep passes for the wrong reason — this project's
    // most-repeated defect. 34 references are read today; 25 is a floor rather than a
    // restatement of the count, and an extractor that returned `[]` fails on it.
    expect(checked).toBeGreaterThan(25);
  });

  it('names no table or function, in any schema, that does not exist', () => {
    // `public.dive_site` instead of `public.dive_sites` is a runtime error on the one server
    // nobody here can reach, and `public.sync_sites` instead of `public.sync_site` would take
    // the whole migration with it. Both sides are read: the names come out of these bodies, and
    // what they are checked against comes out of the schema migration and file 4.
    // File 10's functions are known too: `delete_account` erases through its `erase_place` (#54);
    // and file 11's: the suggest functions mark the sender's version through `mark_version_waiting` (#55).
    const known = new Set([
      ...schema.tables.map((table) => table.name),
      ...[...rpc.functions, ...sync.functions, ...review.functions].map((declared) => declared.name.replace(/^public\./, '')),
      ...versionFunctions,
    ]);
    expect(versionFunctions).toContain('mark_version_waiting');
    const referenced = rpc.functions.flatMap((declared) =>
      qualifiedReferences(withoutLiterals(declared.body), 'public'),
    );
    expect([...new Set(referenced)].filter((name) => !known.has(name)).sort()).toEqual([]);
    expect(referenced.length).toBeGreaterThan(9);

    // `auth` is Supabase's own schema and is not in these migrations, so what may be assumed
    // about it is listed rather than checked — and kept to the two names that are unavoidable.
    const authNames = rpc.functions.flatMap((declared) =>
      qualifiedReferences(withoutLiterals(declared.body), 'auth'),
    );
    expect([...new Set(authNames)].sort()).toEqual(['uid', 'users']);

    // `moderation` is file 12's (#57), which comes after this file: the suggest functions ask it
    // whether the caller is suspended, found when they run. What they name must be a function that
    // file 12 declares, and granted to the diver they run for.
    const moderationFile = readMigrationFile(MODERATION_FILE);
    const moderationFunctions = [...moderationFile.matchAll(/^create or replace function moderation\.([a-z_]+)\(/gm)].map(
      (match) => match[1] as string,
    );
    const moderationNames = rpc.functions.flatMap((declared) =>
      qualifiedReferences(withoutLiterals(declared.body), 'moderation'),
    );
    expect([...new Set(moderationNames)].sort()).toEqual(['caller_suspended']);
    expect(moderationFunctions).toContain('caller_suspended');
    expect(moderationFile).toContain('grant execute on function moderation.caller_suspended() to authenticated;');
  });

  it('every alias declaration names a real table and a reason (§4.1)', () => {
    // The alias lists are what makes the sweep above exact, so a stale entry there is a sweep
    // that checks a table nothing references any more.
    const tables = new Set(schema.tables.map((table) => table.name));
    const declaredNames = rpc.functions.map((declared) => declared.name).sort();
    expect(Object.keys(TABLE_ALIASES).sort()).toEqual(declaredNames);
    expect(Object.keys(OTHER_ALIASES).sort()).toEqual(declaredNames);

    for (const [name, aliases] of Object.entries(TABLE_ALIASES)) {
      for (const [alias, table] of Object.entries(aliases)) {
        expect(`${name}: ${alias} -> ${table}, a table the schema has: ${tables.has(table)}`).toContain(
          'a table the schema has: true',
        );
        expect(qualifiedReferences(withoutLiterals(fn(name).body), alias).length).toBeGreaterThan(0);
      }
    }
    for (const reasons of Object.values(OTHER_ALIASES)) {
      expect(Object.values(reasons).filter((reason) => reason.trim().length < 20)).toEqual([]);
    }
  });

  it('takes the id of a suggestion from the phone and generates none (§6, #54)', () => {
    // §6: ids are client-generated UUIDv7. Since #54 a suggestion is queued on the phone and sent
    // when there is signal, so the phone makes its id and the function files it once
    // (`on conflict (id) do nothing`); this file generates none, which keeps one owner for that rule.
    expect(rpc.statements.join(' ')).not.toMatch(/gen_random_uuid|uuid_generate/i);
  });
});

describe('the phone’s suggestion fields (#54)', () => {
  // `suggestible_fields` is the server's one list; the phone's copy is `domain/suggestion.ts`. A name
  // the server does not list is refused whole (42703) and the queued suggestion dropped.
  const body = readMigrationFile(CATALOGUE_FILE);
  const listed = (branch: string): string[] => {
    const at = body.indexOf(`p_kind = '${branch}'`);
    const open = body.indexOf('array[', at);
    const close = body.indexOf(']', open);
    return [...body.slice(open, close).matchAll(/'([a-z_]+)'/g)].map((match) => match[1] as string);
  };

  it.each([
    ['site', 'site'],
    ['center', 'centre'],
  ] as const)('holds the %s list to the server’s, as sets', (kind, branch) => {
    const server = listed(branch);
    expect(server.length).toBeGreaterThan(10);
    expect([...SUGGESTIBLE_WIRE_NAMES[kind]].sort()).toEqual([...server].sort());
  });
});

describe('place_value_equal and sameValue (#55)', () => {
  const body = readMigrationFile(VERSIONS_FILE);
  const fnText = body.slice(body.indexOf('function public.place_value_equal('), body.indexOf('revoke all on function public.place_value_equal'));

  it('place_value_equal’s set fields are sameValue’s sets', () => {
    const listed = fnText.match(/p_field in \(([^)]*)\)/);
    expect(listed).not.toBeNull();
    const server = [...(listed?.[1] ?? '').matchAll(/'([A-Za-z_]+)'/g)].map((match) => match[1] as string).sort();
    const phone = new Set<string>();
    for (const kind of ['site', 'center'] as const) {
      for (const [wire, key] of PLACE_FIELDS[kind]) {
        if (sameValue(key, ['a', 'b'], ['b', 'a'])) {
          phone.add(wire);
          phone.add(key);
        }
      }
    }
    expect(phone.size).toBeGreaterThan(3);
    expect(server).toEqual([...phone].sort());
  });

  it('place_value_equal trims the characters JavaScript’s trim does', () => {
    // The class is spelled twice in the file (leading, trailing), as `[\\u0009-\\u000d...]` inside an E'' literal.
    const classes = [...fnText.matchAll(/\[((?:\\\\u[0-9a-f]{4}(?:-\\\\u[0-9a-f]{4})?)+)\]\+/g)].map((match) => match[1] as string);
    expect(classes).toHaveLength(2);
    expect(classes[0]).toBe(classes[1]);
    const server = new Set<number>();
    for (const token of (classes[0] as string).matchAll(/\\\\u([0-9a-f]{4})(?:-\\\\u([0-9a-f]{4}))?/g)) {
      const low = parseInt(token[1] as string, 16);
      const high = token[2] ? parseInt(token[2], 16) : low;
      for (let code = low; code <= high; code += 1) server.add(code);
    }
    const phone = new Set<number>();
    for (let code = 0; code <= 0xffff; code += 1) {
      if (String.fromCharCode(code).trim() === '') phone.add(code);
    }
    expect([...server].sort((x, y) => x - y)).toEqual([...phone].sort((x, y) => x - y));
  });
});
