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

/** Every `new.<column> := <expression>` in a trigger body, read into the two forms file 8 may use. */
function assignments(table: CatalogueTable) {
  const body = fn(TRIGGER_FUNCTION[table]).body;
  const text: Record<string, number> = {};
  const sets: Record<string, { items: number; each: number }> = {};
  const other: string[] = [];
  for (const [, column, expression] of body.matchAll(/new\.([a-z_]+)\s*:=\s*([^;]+);/gi)) {
    if (column === undefined || expression === undefined) continue;
    const cut = new RegExp(`^left\\(new\\.${column},\\s*(\\d+)\\)$`, 'i').exec(expression.trim());
    const set = new RegExp(`^public\\.cap_text_set\\(new\\.${column},\\s*(\\d+),\\s*(\\d+)\\)$`, 'i').exec(expression.trim());
    if (cut?.[1] !== undefined) text[column] = Number(cut[1]);
    else if (set?.[1] !== undefined && set[2] !== undefined) sets[column] = { items: Number(set[1]), each: Number(set[2]) };
    else other.push(`new.${column} := ${expression.trim()}`);
  }
  return { text, sets, other };
}

describe('file 8 cuts the community text to the app\'s caps (#59)', () => {
  it.each(TABLES)('cuts exactly the capped columns of %s, at exactly the module\'s numbers', (table) => {
    const found = assignments(table);
    // Anything but the two forms is refused by name: an assignment to `updated_at`, an id or a
    // status would make the trigger a second owner of a rule push_changes or the admin owns.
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

  it.each(TABLES)('returns the row it cut, from a trigger on %s', (table) => {
    const declared = fn(TRIGGER_FUNCTION[table]);
    expect(declared.attributes).toMatch(/^returns trigger\b/);
    expect(declared.body).toMatch(/\breturn new;\s*end;?$/i);
  });

  it.each(TABLES)('fires before every insert and update of a row of %s', (table) => {
    expect(statements).toContain(
      `create or replace trigger ${table}_text_caps before insert or update on public.${table} for each row execute function ${TRIGGER_FUNCTION[table]}()`,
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

  it('revokes every function from PUBLIC and grants only cap_text_set, to authenticated', () => {
    // The triggers fire as the pushing diver (push_changes is `security invoker`), and the trigger
    // functions call `cap_text_set` as that role, so it alone needs EXECUTE back. A trigger function
    // itself is never called by a client: Postgres refuses to call one outside a trigger.
    for (const declared of sql.functions) {
      const types = splitTopLevel(declared.args)
        .map((arg) => arg.trim().split(/\s+/).slice(1).join(' '))
        .filter((type) => type !== '')
        .join(', ');
      expect(statements).toContain(`revoke all on function ${declared.name}(${types}) from public`);
    }
    expect(statements.filter((statement) => statement.startsWith('grant '))).toEqual([
      'grant execute on function public.cap_text_set(jsonb, integer, integer) to authenticated',
    ]);
  });
});
