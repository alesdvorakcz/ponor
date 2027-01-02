import { CATALOGUE_STATUS_VALUES, RESEARCH_VERDICT_VALUES } from '../domain/types';
import { matchParen, parseFunctionSql, readMigrationFile, readMigrations, type ParsedFunction } from '../testing/migrationSql';

/**
 * **File 16 answers the public website, and says itself what is public** (#181).
 *
 * `supabase/migrations/20260902091500_website.sql` holds the six functions the website's pages ask.
 * Row-Level Security lets a guest read hidden and merged places, because a phone has to be told about
 * them; a page for everybody may not show them. So each read of a place there asks for itself whether
 * the place is public, and one read that forgets is a hidden place on a public page. The SQL tests
 * (`supabase/tests/website.sql`) prove the answers; CI does not run them, so this file holds the text
 * to what they proved: every read asks, no key says who made a place, and the parts written twice
 * stay the same. Like the other parity suites it executes nothing.
 */

const FILE = '20260902091500_website.sql';
const { functions } = parseFunctionSql(readMigrationFile(FILE));
const schema = readMigrations();

function fn(name: string): ParsedFunction {
  const found = functions.find((candidate) => candidate.name === `public.${name}`);
  if (!found) throw new Error(`No public.${name} in ${FILE}`);
  return found;
}

function columnsOf(table: string): string[] {
  const found = schema.tables.find((candidate) => candidate.name === table);
  if (!found) throw new Error(`No create table for ${table}`);
  return found.columns.map((column) => column.name);
}

/** What stands between the parentheses that open at the end of `head`, in the nth place it is found. */
function insideCall(body: string, head: string, nth = 0): string {
  let at = -1;
  for (let i = 0; i <= nth; i += 1) {
    at = body.indexOf(head, at + 1);
    if (at === -1) throw new Error(`No ${head} (${nth + 1})`);
  }
  const open = at + head.length - 1;
  return body.slice(open + 1, matchParen(body, open));
}

/** The keys of a `jsonb_build_object(` written one pair after another, each value a column or a call. */
function pairsOf(text: string): [string, string][] {
  return [...text.matchAll(/'([a-z_]+)', (.+?)(?=, '[a-z_]+', |\s*$)/g)].map((match) => [match[1] ?? '', match[2] ?? '']);
}

const SITE_KEYS = [
  'id', 'name', 'country', 'latitude', 'longitude', 'salinity', 'water_body', 'entry', 'min_depth_m', 'max_depth_m', 'altitude_m',
  'site_types', 'suitable_for', 'alt_names', 'description', 'wreck_name', 'wreck_sunk_year', 'research', 'notice', 'source', 'pictures', 'updated_at',
];
const CENTRE_KEYS = [
  'id', 'name', 'country', 'latitude', 'longitude', 'website', 'address', 'phone', 'email', 'opening_hours', 'services', 'agencies',
  'description', 'source', 'updated_at',
];

describe('what the public website asks the server (#181)', () => {
  it('is six functions that read as whoever asks, and write nothing', () => {
    expect(functions.map((candidate) => candidate.name)).toEqual([
      'public.website_index',
      'public.website_places',
      'public.website_site',
      'public.website_centre',
      'public.website_search',
      'public.website_look',
    ]);
    for (const candidate of functions) {
      expect(`${candidate.name}: ${candidate.attributes}`).toBe(
        `${candidate.name}: returns jsonb language sql stable security invoker set search_path = '' as`,
      );
    }
  });

  it('asks of every place it reads whether it is public, in its own words', () => {
    let reads = 0;
    for (const { name, body } of functions) {
      for (const read of body.matchAll(/\b(?:from|join) public\.(?:dive_sites|dive_centers) as ([a-z])\b/g)) {
        reads += 1;
        const alias = read[1] ?? '';
        // Up to where the select this read is in ends: its closing parenthesis, or `union all`.
        const rest = body.slice(read.index);
        let depth = 0;
        let end = rest.length;
        for (let i = 0; i < rest.length; i += 1) {
          if (rest[i] === '(') depth += 1;
          if (rest[i] === ')') depth -= 1;
          if (depth < 0 || (depth === 0 && rest.startsWith(' union all ', i))) {
            end = i;
            break;
          }
        }
        const select = rest.slice(0, end);
        const asked = select.includes(`${alias}.approved_at is not null and ${alias}.status = 'active' and ${alias}.deleted_at is null`);
        // The one other read finds a row by its end and then says what became of it.
        const byEnd = select.includes(`right(${alias}.id::text, 12) = p_end and ${alias}.approved_at is not null order by`);
        // And `website_look`'s, which only says whose place the end is now: `s` is asked in its stead.
        const named = select.includes(`right(${alias}.id::text, 12) = a.an_end and ${alias}.approved_at is not null and ${alias}.deleted_at is null join public.dive_sites as s on`);
        expect(`${name} reads ${read[0]}: ${asked || byEnd || named}`).toBe(`${name} reads ${read[0]}: true`);
        if (byEnd) expect(body).toContain("when f.status = 'active' and f.deleted_at is null then jsonb_build_object( 'state', 'active',");
      }
    }
    expect(reads).toBe(18);
  });

  it('compares with the words the app knows', () => {
    const text = functions.map((candidate) => candidate.body).join('\n');
    const statuses = [...text.matchAll(/\.status = '([^']*)'/g)].map((match) => match[1] ?? '');
    expect([...new Set(statuses)].sort()).toEqual(['active', 'merged']);
    for (const status of statuses) expect(CATALOGUE_STATUS_VALUES).toContain(status);
    const verdicts = [...text.matchAll(/\.research is not distinct from '([^']*)'/g)].map((match) => match[1] ?? '');
    expect(verdicts).toEqual(['verified']);
    expect(RESEARCH_VERDICT_VALUES).toContain(verdicts[0]);
  });

  it.each([
    ['website_site', "'site', jsonb_build_object(", SITE_KEYS, 'dive_sites'],
    ['website_centre', "'centre', jsonb_build_object(", CENTRE_KEYS, 'dive_centers'],
  ])('%s hands out exactly the public columns, each under its own name', (name, head, keys, table) => {
    const pairs = pairsOf(insideCall(fn(name).body, head));
    expect(pairs.map(([key]) => key)).toEqual(keys);
    for (const [key, value] of pairs) {
      const expected =
        key === 'latitude'
          ? 'extensions.st_y(f.location::extensions.geometry)'
          : key === 'longitude'
            ? 'extensions.st_x(f.location::extensions.geometry)'
            : key === 'updated_at'
              ? 'public.iso_z(f.updated_at)'
              : `f.${key}`;
      expect(`${key}: ${value}`).toBe(`${key}: ${expected}`);
      if (key !== 'latitude' && key !== 'longitude') expect(columnsOf(table)).toContain(key);
    }
  });

  it('never hands out a row whole, who made a place, or how it was approved', () => {
    for (const { name, body } of functions) {
      expect(`${name}: ${/to_jsonb\(|row_to_json|created_by|approved_via|rejected_at|rejection_note/.exec(body)?.[0] ?? 'nothing'}`).toBe(`${name}: nothing`);
      // `approved_at` is asked, and stands beside no key.
      expect(body).not.toContain("'approved_at'");
    }
  });

  it('writes the short row the same for a list and for a search', () => {
    const places = fn('website_places').body;
    const search = fn('website_search').body;
    // A site's row is the first in both, a centre's the second.
    expect(insideCall(search, 'jsonb_build_array(', 0)).toBe(insideCall(places, 'jsonb_build_array(', 0));
    expect(insideCall(search, 'jsonb_build_array(', 1)).toBe(insideCall(places, 'jsonb_build_array(', 1));
  });

  it('answers what is near the same for a site and for a centre', () => {
    const near = "'near', (";
    expect(insideCall(fn('website_centre').body, near)).toBe(insideCall(fn('website_site').body, near));
  });

  it('writes a site a centre goes to as it writes one that is near', () => {
    const { body } = fn('website_centre');
    const [near, goes] = ["'near', (", "'goes', ("].map((head) => insideCall(insideCall(body, head), 'jsonb_build_object('));
    expect(goes).toBe(near);
  });
});
