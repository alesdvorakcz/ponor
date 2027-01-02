import { CONDITION_SCALE_VALUES, VISIBILITY_VALUES, WEATHER_VALUES } from '../domain/types';
import { matchParen, parseFunctionSql, readMigrationFile, readMigrations, type ParsedFunction } from '../testing/migrationSql';

/**
 * **File 19 tells others what a diver let out, and nothing else of the dive** (#43).
 *
 * `supabase/migrations/20260902091800_reviews.sql` reads private dives as its owner and answers other
 * divers and guests. What may go wrong there is silent: one key too many in an answer, one read that
 * forgets a hidden review. The SQL tests (`supabase/tests/reviews.sql`) prove the answers against a real
 * server; CI does not run them, so this file holds the text to what they proved. Like the other parity
 * suites it executes nothing.
 */

const FILE = '20260902091800_reviews.sql';
const { functions, statements } = parseFunctionSql(readMigrationFile(FILE));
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

/** The keys of every `jsonb_build_object(` in a body, the nested ones too. */
function keysOf(body: string): string[] {
  const head = 'jsonb_build_object(';
  const keys: string[] = [];
  for (let at = body.indexOf(head); at !== -1; at = body.indexOf(head, at + 1)) {
    const open = at + head.length - 1;
    const inside = body.slice(open + 1, matchParen(body, open));
    for (const match of inside.matchAll(/(?:^\s*|, )'([a-z_]+)', /g)) keys.push(match[1] ?? '');
  }
  return [...new Set(keys)].sort();
}

/** What of a dive is its diver's alone: every column but these is private, a column added later included. */
const MAY_LEAVE_A_DIVE = [
  'id', 'user_id', 'status', 'deleted_at', // read to decide, never told
  'site_id', 'date', 'rating', 'share', 'review', 'review_skips',
  'max_depth_m', 'water_temp_c', 'visibility', 'visibility_m', 'waves', 'current', 'surge', 'weather',
];

/** What only a review's writer is told. */
const WRITERS_ALONE = ['state', 'hidden_reason', 'editable_until', 'dive_id'];

describe('a review is a copy of named fields (#43)', () => {
  const trigger = fn('dive_review');

  it('reads only what a dive may give', () => {
    const read = [...trigger.body.matchAll(/\b(?:new|old)\.([a-z_]+)/g)].map((match) => match[1] ?? '');
    expect([...new Set(read)].filter((column) => !MAY_LEAVE_A_DIVE.includes(column))).toEqual([]);
    // Floored, and every name on the list is a real column, so neither side can empty out.
    expect(new Set(read).size).toBeGreaterThan(15);
    expect(MAY_LEAVE_A_DIVE.filter((column) => !columnsOf('dives').includes(column))).toEqual([]);
  });

  it('has no column for the times, the people, the notes, the gas or the dive\'s own title', () => {
    for (const column of ['time_in', 'duration_min', 'buddy', 'guide', 'notes', 'title', 'tanks', 'gear', 'course', 'site_name', 'center_name']) {
      expect(columnsOf('dives')).toContain(column);
      expect(columnsOf('reviews')).not.toContain(column);
    }
  });

  it('is made by a trigger after the dive is written, as the owner', () => {
    expect(statements).toContain(
      'create or replace trigger dive_review after insert or update on public.dives for each row execute function public.dive_review()',
    );
    expect(trigger.attributes).toContain('security definer');
  });

  it('catches what goes wrong in making one, and never in taking one back', () => {
    // A delete that failed quietly would leave words public that their writer believes are gone.
    const guarded = trigger.body.slice(trigger.body.indexOf('return null; end if; begin '));
    expect(trigger.body.match(/perform public\.take_back_reviews\(/g)).toHaveLength(1);
    expect(guarded).toContain('insert into public.reviews');
    expect(guarded).not.toContain('take_back_reviews');
    expect(guarded).toMatch(/exception when others then raise warning/);
    expect(fn('take_back_reviews').body).not.toContain('exception');
  });

  it('deletes one in a single place, which keeps the row of a hidden one', () => {
    // Or its writer would bring it back by deleting it and writing it again.
    const deleting = functions.filter((declared) => /delete from public\.reviews\b/.test(declared.body)).map((declared) => declared.name);
    expect(deleting).toEqual(['public.take_back_reviews']);
    expect(fn('take_back_reviews').body).toContain("delete from public.reviews as r where r.id = any (p_ids) and r.state <> 'hidden'");
    for (const name of ['dive_review', 'save_center_review', 'save_review_update']) expect(fn(name).body).toMatch(/state = 'hidden'/);
  });

  it('lets only the words and levels the phone has reach anybody', () => {
    // `visibility` and `weather` are text a client may push anything in, and the word list does not read them.
    const words = (values: readonly string[]) => `in (${values.map((value) => `'${value}'`).join(', ')})`;
    expect(trigger.body).toContain(`new.visibility ${words(VISIBILITY_VALUES)} then new.visibility end`);
    expect(trigger.body).toContain(`new.weather ${words(WEATHER_VALUES)} then new.weather end`);
    expect(fn('site_figures').body).toContain(`d.visibility ${words(VISIBILITY_VALUES)} then d.visibility end`);
    const levels = `between ${CONDITION_SCALE_VALUES[0]} and ${CONDITION_SCALE_VALUES[CONDITION_SCALE_VALUES.length - 1]}`;
    for (const level of ['waves', 'current', 'surge']) expect(trigger.body).toContain(`new.${level} ${levels} then new.${level} end`);
    expect(fn('site_figures').body).toContain(`d.current ${levels} then d.current end`);
  });

  it('keeps the answer of a dive against a copy that was never asked', () => {
    expect(statements).toContain('create or replace trigger dive_share_kept before update on public.dives for each row execute function public.dive_share_kept()');
    expect(fn('dive_share_kept').body).toBe(
      'begin if new.share is null and old.share is not null then new.share := old.share; new.review := old.review; new.review_skips := old.review_skips; end if; return new; end;',
    );
  });

  it('keeps the week by this server\'s clock', () => {
    for (const table of ['reviews', 'review_updates']) {
      const column = schema.tables.find((found) => found.name === table)?.columns.find((found) => found.name === 'editable_until');
      expect(column?.definition).toContain("default now() + interval '7 days'");
    }
    expect(trigger.body).toContain('v_open := now() < v_until');
  });
});

describe('what others are told (#43)', () => {
  const json = fn('review_json');

  it('leaves out the dive, the account and when it was written', () => {
    const keys = keysOf(json.body);
    for (const column of ['user_id', 'created_at', 'updated_at', 'kind', 'place_id']) expect(keys).not.toContain(column);
    // What only the writer is told stands behind `p_own`, in both of the places that say it.
    const forAll = json.body
      .replace(/case when p_own then jsonb_build_object\('id', u\.id, .*? else '\{\}'::jsonb end/, '')
      .replace(/case when p_own then jsonb_build_object\( 'state'.*? else '\{\}'::jsonb end/, '');
    expect(forAll.length).toBeLessThan(json.body.length - 200);
    for (const key of WRITERS_ALONE) expect(keysOf(forAll)).not.toContain(key);
    expect(forAll).not.toContain('u.id,');
  });

  it('calls it for others with false, and with true only for the caller\'s own', () => {
    for (const declared of functions) {
      for (const call of declared.body.matchAll(/public\.review_json\(r, (true|false)\)/g)) {
        const own = call[1] === 'true';
        expect(`${declared.name}: ${String(own)}`).toBe(`${declared.name}: ${String(['public.my_reviews', 'public.place_reviews'].includes(declared.name))}`);
      }
    }
    expect(fn('my_reviews').body).toContain('where r.user_id = (select auth.uid()) and not r.taken_back');
    expect(fn('place_reviews').body).toMatch(/public\.review_json\(r, true\) from public\.reviews as r where r\.user_id = v_uid/);
  });

  it('reads the reviews of others through the view that leaves out what may not be read', () => {
    const view = statements.find((statement) => statement.startsWith('create or replace view public.visible_reviews')) ?? '';
    for (const rule of ["r.state = 'public' and not r.taken_back", 'c.suspended_at is not null', 'b.blocker = (select auth.uid()) and b.blocked = r.user_id']) expect(view).toContain(rule);
    expect(statements).toContain('revoke all on table public.visible_reviews from anon, authenticated');
    for (const name of ['review_list', 'diver_reviews']) {
      // The table itself is only joined by the id of a row the view gave.
      expect(fn(name).body).toContain('public.visible_reviews as r');
      for (const join of fn(name).body.matchAll(/(from|join) public\.reviews as r( on [^)]*)?/g)) expect(join[0]).toBe('join public.reviews as r on r.id = s.id');
    }
  });

  it('names nobody in the averages, and counts only what was shared', () => {
    const body = fn('site_figures').body;
    expect(body).toContain("d.share in ('review', 'anonymous') and d.deleted_at is null");
    expect(keysOf(body)).toEqual(['average', 'current', 'divers', 'dives', 'high', 'low', 'rating', 'value', 'visibility', 'visibility_m', 'water_by_month', 'water_temp_c']);
    const read = [...body.matchAll(/\bd\.([a-z_]+)/g)].map((match) => match[1] ?? '').filter((column) => column !== 'updated_at');
    expect([...new Set(read)].filter((column) => !MAY_LEAVE_A_DIVE.includes(column))).toEqual([]);
  });
});

describe('who reads and writes the tables (#43)', () => {
  it.each(['reviews', 'review_updates', 'diver_blocks'])('%s is closed to both client roles', (table) => {
    expect(statements).toContain(`alter table public.${table} enable row level security`);
    expect(statements).toContain(`revoke all on table public.${table} from anon, authenticated`);
    expect(statements.filter((statement) => /^(grant|create policy)\b/.test(statement) && new RegExp(`\\bpublic\\.${table}\\b`).test(statement))).toEqual([]);
  });

  it('asks who is calling before it writes', () => {
    for (const name of ['set_sharing', 'save_center_review', 'delete_center_review', 'save_review_update', 'block_diver', 'unblock_diver']) {
      expect(fn(name).body).toMatch(/if v_uid is null then raise exception '[^']*' using errcode = '28000'/);
    }
  });

  it('pins the search path of every function', () => {
    for (const declared of functions) expect(`${declared.name}: ${declared.attributes}`).toContain("set search_path = ''");
  });
});
