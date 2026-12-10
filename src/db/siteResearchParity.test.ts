import { matchParen, parseFunctionSql, qualifiedReferences, readMigrationFile, readMigrations } from '../testing/migrationSql';

/**
 * **File 9 serves a site's researched detail one site at a time, and closes everything else** (#91).
 *
 * `supabase/migrations/20260902090800_site_research.sql` holds the rich row each researched site
 * gets (`dive_site_details`), the three tables that never leave the server (provenance, facts,
 * review notes) and `site_details`, the one door a phone reads the rich row through. Guests use
 * that door too (#28), so it runs as its owner — the second `security definer` function in this
 * schema, after `delete_account` — and everything that makes that safe is a property of its text:
 * it reads one table, by its one argument, asks the site's own row whether the caller may see it
 * (#54), and names every key it returns. This file holds the SQL
 * to those properties. Like the other parity suites it executes nothing; the throwaway Postgres run
 * in #91's PR is what showed the SQL runs and refuses what it says.
 */

const FILE = '20260902090800_site_research.sql';
const ADMIN_FILE = '20260902091200_admin.sql';
const sql = parseFunctionSql(readMigrationFile(FILE));
const statements = sql.statements.map((statement) => statement.toLowerCase());
const schema = readMigrations();

const DETAILS = 'dive_site_details';
const SERVER_ONLY = ['catalogue_provenance', 'dive_site_facts', 'dive_site_review_notes'];
const CLOSED = [DETAILS, ...SERVER_ONLY];

const details = (() => {
  const found = sql.functions.find((candidate) => candidate.name === 'public.site_details');
  if (!found) throw new Error(`No public.site_details in ${FILE}`);
  return found;
})();

function columnsOf(table: string): string[] {
  const found = schema.tables.find((candidate) => candidate.name === table);
  if (!found) throw new Error(`No create table for ${table}`);
  return found.columns.map((column) => column.name);
}

/** The text of the `jsonb_build_object(` call that follows `'conditions', `. */
function conditionsObject(): string {
  const head = "'conditions', jsonb_build_object(";
  const at = details.body.indexOf(head);
  if (at === -1) throw new Error('site_details builds no conditions object');
  const open = at + head.length - 1;
  return details.body.slice(open + 1, matchParen(details.body, open));
}

const CONDITIONS = [
  'visibility_min_m',
  'visibility_max_m',
  'current',
  'best_months',
  'water_temp_min_c',
  'water_temp_max_c',
];

describe('site_details serves one site\'s researched detail (#91)', () => {
  it('serves every column of dive_site_details by name, and nothing else', () => {
    // Every key is written out, never `to_jsonb(d)`: a column added to the table later stays on
    // the server until somebody adds it to the document on purpose. `created_at` is bookkeeping.
    const served = [...new Set(qualifiedReferences(details.body, 'd'))].sort();
    expect(served).toEqual(columnsOf(DETAILS).filter((column) => column !== 'created_at').sort());
    expect(details.body).not.toContain('to_jsonb(');
    // Each under its own name, so the phone's parser and the table agree on spelling.
    for (const column of served) {
      expect(details.body).toMatch(new RegExp(`'${column}', (public\\.iso_z\\()?d\\.${column}\\b`));
    }
  });

  it('serves the sources behind each researched field, as a column that cannot be null (#93)', () => {
    const table = schema.tables.find((candidate) => candidate.name === DETAILS);
    const column = table?.columns.find((candidate) => candidate.name === 'field_sources');
    expect(column).toBeDefined();
    expect(JSON.stringify(column).toLowerCase()).toContain('jsonb');
    expect(JSON.stringify(column).toLowerCase()).toContain('not null');
    expect(details.body).toContain("'field_sources', d.field_sources");
  });

  it('nests the six conditions under one key, as the phone reads them', () => {
    const nested = conditionsObject();
    expect(qualifiedReferences(nested, 'd').sort()).toEqual([...CONDITIONS].sort());
    // …and nowhere else, so a condition cannot reach the page twice under two names.
    const outside = details.body.replace(nested, '');
    expect(CONDITIONS.filter((column) => outside.includes(`d.${column}`))).toEqual([]);
  });

  it('spells its timestamps through iso_z, as every sync RPC does', () => {
    expect(details.body).toContain("'researched_at', public.iso_z(d.researched_at)");
    expect(details.body).toContain("'updated_at', public.iso_z(d.updated_at)");
  });

  it('reads one table, by its one argument, and the site only to ask whether the caller may see it (#54)', () => {
    expect(details.args).toBe('p_site_id uuid');
    expect([...new Set(qualifiedReferences(details.body, 'public'))].sort()).toEqual([DETAILS, 'dive_sites', 'iso_z']);
    // It runs as its owner, so file 3's SELECT policy does not narrow it: the policy's own test does,
    // on the one site asked for. Research can reach a place while it is in review (#92), and until it
    // is public that place, its research included, is its creator's alone.
    const tail = details.body.slice(details.body.lastIndexOf('from public.dive_site_details')).replace(/;$/, '');
    expect(tail).toBe(
      'from public.dive_site_details as d where d.site_id = p_site_id ' +
        'and exists (select 1 from public.dive_sites as s where s.id = p_site_id ' +
        'and (s.approved_at is not null or s.created_by = (select auth.uid())))',
    );
  });

  it('runs as its owner, with an empty search_path, called the way every client RPC is', () => {
    expect(details.attributes).toMatch(/^returns jsonb\b/);
    expect(details.attributes).toContain('language sql');
    expect(details.attributes).toContain('security definer');
    expect(details.attributes).toContain("set search_path = ''");
    // `volatile`, as files 4 and 6 mark every function a client calls: supabase-js posts.
    expect(details.attributes).toContain('volatile');
  });

  it('is the only function in file 9, granted to anon and authenticated by name and to nobody else', () => {
    expect(sql.functions.map((declared) => declared.name)).toEqual(['public.site_details']);
    // Revoked by name from both client roles, whom the project's default privileges grant EXECUTE on
    // every new function (#60), then granted back to both on purpose: a guest reads researched detail
    // (#28), and the grant is a decision someone can read.
    expect(statements).toContain('revoke all on function public.site_details(uuid) from public, anon, authenticated');
    expect(statements.filter((statement) => statement.startsWith('grant '))).toEqual([
      'grant execute on function public.site_details(uuid) to anon, authenticated',
    ]);
  });
});

describe('the tables file 9 keeps on the server (#91)', () => {
  it.each(CLOSED)('closes %s: row-level security on, everything revoked, no policy, no grant', (table) => {
    expect(statements).toContain(`alter table public.${table} enable row level security`);
    expect(statements).toContain(`revoke all on table public.${table} from anon, authenticated`);
    const everywhere = schema.statements.map((statement) => statement.toLowerCase());
    expect(everywhere.filter((statement) => /^create policy\b/.test(statement) && statement.includes(` on public.${table} `))).toEqual([]);
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes(`public.${table} `))).toEqual([]);
  });

  it('keeps one rich row per site, keyed by the site itself', () => {
    const table = schema.tables.find((candidate) => candidate.name === DETAILS);
    expect(table?.columns.find((column) => column.name === 'site_id')?.definition).toBe(
      'uuid primary key references public.dive_sites (id)',
    );
  });

  it('reads the server-only tables from no function at all', () => {
    // Provenance, facts and review notes are the import's and the admin's (Studio). A function that
    // named one would be a door to it, whatever its grants say. The one function that names two of
    // them is file 10's `erase_place` (#54), and it reads nothing from them: it deletes an erased
    // site's rows, by that site's id, and is granted to nobody (reviewParity.test.ts).
    const bodies = schema.statements.filter((statement) => /^create (or replace )?function\b/i.test(statement));
    expect(bodies.length).toBeGreaterThan(10);
    const erase = bodies.filter((statement) => statement.startsWith('create or replace function public.erase_place('));
    expect(erase).toHaveLength(1);
    // The one other exception (#56): research's tables were made for the admin, and only the admin
    // reaches them, so file 13's `admin_*` functions may name them. Each is a definer whose body
    // runs `public.require_admin()` first, and each is granted to `authenticated` and nobody else
    // (functionGrantsParity.test.ts keeps ADMIN_CALLABLE to exactly these).
    const adminFile = readMigrationFile(ADMIN_FILE);
    const adminFunctions = parseFunctionSql(adminFile).statements.filter((statement) =>
      /^create or replace function public\.admin_/i.test(statement),
    );
    expect(adminFunctions.length).toBeGreaterThanOrEqual(11);
    for (const statement of adminFunctions) {
      const name = /^create or replace function (public\.admin_\w+)\(/i.exec(statement)?.[1] ?? '';
      expect(statement).toMatch(/\bas \$\$\s*(declare[\s\S]*?)?begin\s+perform public\.require_admin\(\);/i);
      expect(adminFile).toContain(`grant execute on function ${name}(`);
    }
    const adminBodies = bodies.filter((statement) => adminFunctions.includes(statement));
    for (const table of SERVER_ONLY) {
      expect(bodies.filter((statement) => statement.includes(table) && !erase.includes(statement) && !adminBodies.includes(statement))).toEqual([]);
      const named = (erase[0] ?? '').split(';').filter((statement) => statement.includes(table));
      expect(named.every((statement) => statement.trim().startsWith(`delete from public.${table} as `))).toBe(true);
    }
    expect((erase[0] ?? '').split(';').filter((statement) => /dive_site_facts|dive_site_review_notes/.test(statement))).toHaveLength(2);
  });

  it('indexes a site\'s region, for the filter', () => {
    expect(statements).toContain('create index if not exists dive_sites_region_id_idx on public.dive_sites (region_id)');
  });
});
