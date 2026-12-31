import { SET_CAPS, TEXT_CAPS, UNCAPPED_TEXT_COLUMNS, type CatalogueTable } from '../domain/catalogueCaps';
import { parseFunctionSql, readMigrationFile, readMigrations, splitTopLevel, type ParsedFunction } from '../testing/migrationSql';

/**
 * **File 8 cuts the community text to the caps the app holds a diver to** (#59).
 *
 * `src/domain/catalogueCaps.ts` is where the numbers are decided, and the create page reads them;
 * `supabase/migrations/20260902090700_text_caps.sql` is where the server enforces them, in a
 * trigger on each community table. Nothing else connects the two, so this file reads the SQL and
 * holds it to the module: the same columns, the same numbers, every text column of both tables
 * covered, and nothing else touched. Like the other parity suites it executes nothing — that the
 * SQL runs, and cuts what it says, was proven on a throwaway Postgres (the PR records how).
 */

const CAPS_FILE = '20260902090700_text_caps.sql';
const sql = parseFunctionSql(readMigrationFile(CAPS_FILE));
const statements = sql.statements.map((statement) => statement.toLowerCase());

const TRIGGER_FUNCTION: Record<CatalogueTable, string> = {
  dive_sites: 'public.cap_site_text',
  dive_centers: 'public.cap_center_text',
};
const TABLES = Object.keys(TRIGGER_FUNCTION) as CatalogueTable[];

function fn(name: string): ParsedFunction {
  const found = sql.functions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No function ${name} in ${CAPS_FILE}`);
  return found;
}

/**
 * **Every statement of a trigger body**, sorted into the two forms file 8 may use, the one
 * `return new` it must end on, and everything else.
 *
 * Read statement by statement rather than by searching for `new.x :=`, so that nothing else can
 * hide in the body: PL/pgSQL also assigns with `=`, and with `select … into new.x`, and an early
 * `return null` in a BEFORE trigger silently drops the write. Each of those lands in `other`.
 */
function statementsOf(table: CatalogueTable) {
  const body = fn(TRIGGER_FUNCTION[table]).body.trim();
  const inner = /^begin\s+([\s\S]*?)\s*end;?$/i.exec(body)?.[1];
  if (inner === undefined) throw new Error(`${TRIGGER_FUNCTION[table]} is not one begin … end block`);
  const text: Record<string, number> = {};
  const sets: Record<string, { items: number; each: number }> = {};
  const returns: string[] = [];
  const other: string[] = [];
  for (const statement of inner.split(';').map((part) => part.trim()).filter((part) => part !== '')) {
    const assigned = /^new\.([a-z_]+)\s*:=\s*(.+)$/i.exec(statement);
    const column = assigned?.[1];
    const expression = assigned?.[2];
    const cut = column === undefined ? null : new RegExp(`^left\\(new\\.${column},\\s*(\\d+)\\)$`, 'i').exec(expression ?? '');
    const set =
      column === undefined ? null : new RegExp(`^public\\.cap_text_set\\(new\\.${column},\\s*(\\d+),\\s*(\\d+)\\)$`, 'i').exec(expression ?? '');
    if (column !== undefined && cut?.[1] !== undefined) text[column] = Number(cut[1]);
    else if (column !== undefined && set?.[1] !== undefined && set[2] !== undefined) sets[column] = { items: Number(set[1]), each: Number(set[2]) };
    else if (/^return\b/i.test(statement)) returns.push(statement.toLowerCase());
    else other.push(statement);
  }
  return { text, sets, returns, other };
}

describe('file 8 cuts the community text to the app\'s caps (#59)', () => {
  it.each(TABLES)('cuts exactly the capped columns of %s, at exactly the module\'s numbers', (table) => {
    const found = statementsOf(table);
    // Any statement but the two forms and the closing `return new` is refused by name: an
    // assignment to `updated_at`, an id or a status, however it is spelled, would make the trigger
    // a second owner of a rule push_changes or the admin owns.
    expect(found.other).toEqual([]);
    expect(found.text).toEqual(TEXT_CAPS[table]);
    expect(found.sets).toEqual(SET_CAPS[table]);
  });

  it.each(TABLES)('leaves no text or jsonb column of %s uncapped', (table) => {
    const declared = readMigrations().tables.find((candidate) => candidate.name === table);
    if (!declared) throw new Error(`No create table for ${table}`);
    const textual = declared.columns
      .filter((column) => /^(text|jsonb)\b/.test(column.definition))
      .map((column) => column.name)
      .sort();
    const covered = [...Object.keys(TEXT_CAPS[table]), ...Object.keys(SET_CAPS[table]), ...Object.keys(UNCAPPED_TEXT_COLUMNS)];
    expect(textual.filter((column) => !covered.includes(column))).toEqual([]);
    // …and the module names no column the table does not have, so a typo cannot pass as a cap.
    const columns = declared.columns.map((column) => column.name);
    expect([...Object.keys(TEXT_CAPS[table]), ...Object.keys(SET_CAPS[table])].filter((name) => !columns.includes(name))).toEqual([]);
  });

  it('cuts a centre’s sites where file 17 cuts them, so a list that was cut never looks changed (#196)', () => {
    const refresh = parseFunctionSql(readMigrationFile('20260902091600_center_sites.sql')).functions.find(
      (candidate) => candidate.name === 'public.refresh_center_sites',
    );
    expect(/\blimit (\d+)\b/.exec(refresh?.body ?? '')?.[1]).toBe(String(SET_CAPS.dive_centers.site_ids?.items));
  });

  it.each(TABLES)('returns the row it cut, from a trigger on %s, and returns nowhere else', (table) => {
    const declared = fn(TRIGGER_FUNCTION[table]);
    expect(declared.attributes).toMatch(/^returns trigger\b/);
    expect(declared.body).toMatch(/\breturn new;\s*end;?$/i);
    // An earlier `return null` in a BEFORE trigger skips the write, and push_changes' `returning`
    // would then not carry the row at all.
    expect(statementsOf(table).returns).toEqual(['return new']);
  });

  it.each(TABLES)('fires before every insert and update of a row of %s', (table) => {
    expect(statements).toContain(
      `create or replace trigger ${table}_text_caps before insert or update on public.${table} for each row execute function ${TRIGGER_FUNCTION[table]}()`,
    );
  });

  // What every phone folds and draws is a list of strings in the order it was written, so each of
  // these clauses is a promise about a downloaded catalogue. They were proven on a throwaway
  // Postgres (#59's PR); this pins the text that was proven.
  it('keeps the first items of a set in order, as strings, without its nulls', () => {
    const set = fn('public.cap_text_set');
    // A non-array is `[]`, as push's own `sync_json_array` makes it; and not `strict`, which would
    // answer a SQL null with null in a NOT NULL column.
    expect(set.body).toContain("when jsonb_typeof(p_value) is distinct from 'array' then '[]'::jsonb");
    expect(set.attributes).toContain('immutable');
    expect(set.attributes).not.toMatch(/\bstrict\b/);
    // A JSON null is dropped before the count, so it never takes one of the kept places.
    expect(set.body).toContain("where jsonb_typeof(items.item) <> 'null' order by items.ordinal limit p_items");
    // A string keeps its own text; anything else becomes its JSON text; each is cut.
    expect(set.body).toContain(
      "to_jsonb(left(case when jsonb_typeof(kept.item) = 'string' then kept.item #>> '{}' else kept.item::text end, p_each)) order by kept.ordinal)",
    );
  });

  it('declares only these triggers, and only these functions', () => {
    expect(statements.filter((statement) => /^create (or replace )?trigger\b/.test(statement))).toHaveLength(TABLES.length);
    expect(sql.functions.map((declared) => declared.name).sort()).toEqual(
      ['public.cap_text_set', ...Object.values(TRIGGER_FUNCTION)].sort(),
    );
  });
});

describe('who runs file 8\'s functions (DESIGN.md §5)', () => {
  it('runs each as the caller, with an empty search_path', () => {
    for (const declared of sql.functions) {
      expect(`${declared.name}: ${declared.attributes}`).toContain('security invoker');
      expect(`${declared.name}: ${declared.attributes}`).not.toContain('security definer');
      expect(`${declared.name}: ${declared.attributes}`).toContain("set search_path = ''");
    }
  });

  it('revokes every function from public, anon and authenticated, and grants only cap_text_set, to authenticated', () => {
    // By name, not only `from public`: on Supabase the project's default privileges grant both client
    // roles EXECUTE on every new function (#60). The triggers fire as the pushing diver (push_changes
    // is `security invoker`), and the trigger functions call `cap_text_set` as that role, so it alone
    // needs EXECUTE back. A trigger function needs no grant to fire.
    for (const declared of sql.functions) {
      const types = splitTopLevel(declared.args)
        .map((arg) => arg.trim().split(/\s+/).slice(1).join(' '))
        .filter((type) => type !== '')
        .join(', ');
      expect(statements).toContain(`revoke all on function ${declared.name}(${types}) from public, anon, authenticated`);
    }
    expect(statements.filter((statement) => statement.startsWith('grant '))).toEqual([
      'grant execute on function public.cap_text_set(jsonb, integer, integer) to authenticated',
    ]);
  });
});
