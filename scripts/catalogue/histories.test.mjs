// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Random histories of one place that two sources have
// (#236): the sources, the research, the owner's answers and the admin each change something, and the import
// runs after every change. Whatever happens, a run may not stop, write again what it just wrote, or take away
// what a person decided. The histories are the same on every run (a seed each), and a failure prints its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decide } from './import.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';

const OURS = '01a2c65d-0000-7000-8000-00000000000a';
const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
const REGIONS = [{ id: '019ad000-0000-7000-8000-0000000000a1', name: 'South', countries: ['MT'], areas: [{ box: [35.5, 14, 36.5, 15] }] }];
const HISTORIES = 400;
const CHANGES = 8;

/** A generator of numbers from 0 to 1, the same ones for the same seed (mulberry32). */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
const north = (metres) => ({ lat: 35.9 + metres / 111_195, lon: 14.5 });

/** The sources of one history, and what may happen to them. */
const world = (next) => {
  const pick = (...options) => options[Math.floor(next() * options.length)];
  let day = Date.parse('2026-12-01T12:00:00Z');
  const now = () => new Date((day += 86_400_000)).toISOString();
  const element = { metres: pick(0, 150, 1100), name: pick('Kelpstone', 'Stone Gate'), depth: undefined, there: next() < 0.8 };
  const lines = { [OURS]: { metres: 0, name: 'Kelpstone', source: 'wikidata' }, [SECOND]: next() < 0.3 ? { metres: 60, name: 'Kelpstone', source: 'fknms' } : null };
  const results = new Map();
  const answers = new Map();
  const research = (key) => {
    const ours = key.startsWith('site:');
    const name = ours ? 'Kelpstone' : element.name;
    results.set(
      key,
      result({
        key,
        osm: { id: ours ? null : 'node/1', name, ...north(0), tags: ours ? {} : { name, sport: 'scuba_diving' } },
        researched_at: now(),
        verdict: pick('verified', 'verified', 'verified', 'unclear', 'no'),
        notice: pick(null, null, null, 'prohibited'),
        compact: { ...result().compact, name: pick(null, null, 'Kelp Stone'), max_depth_m: pick(null, 16, 30), alt_names: pick([], ['Old Stone']) },
      }),
    );
  };
  for (const key of ['osm:node/1', `site:${OURS}`, `site:${SECOND}`]) if (next() < 0.8) research(key);
  const changes = {
    'OpenStreetMap loses or gets the element': () => (element.there = !element.there),
    'OpenStreetMap moves it': () => (element.metres = pick(0, 150, 300, 1100)),
    'OpenStreetMap renames it': () => (element.name = pick('Kelpstone', 'Stone Gate', 'Gate of Stone')),
    'OpenStreetMap gives a depth': () => (element.depth = pick(10, 20, undefined)),
    'the list moves its pin': () => lines[OURS] && (lines[OURS].metres = pick(0, 40, 500)),
    'the list corrects its source': () => lines[OURS] && (lines[OURS].source = pick('wikidata', 'submersion')),
    'the line leaves or comes back': () => (lines[OURS] = lines[OURS] ? null : { metres: 0, name: 'Kelpstone', source: 'wikidata' }),
    'the element is researched': () => research('osm:node/1'),
    'ours is researched': () => research(`site:${OURS}`),
    'a result is taken out': () => results.delete(pick('osm:node/1', `site:${OURS}`)),
    'the owner answers': () => {
      const id = pick(OURS, OURS, SECOND);
      answers.set(`${id} osm:node/1`, { id, key: 'osm:node/1', answer: pick('yes', 'yes', 'no'), pin: pick('ours', 'osm') });
    },
  };
  const inputs = () => ({
    elements: element.there ? [{ type: 'node', id: 1, ...north(element.metres), tags: { name: element.name, sport: 'scuba_diving', ...(element.depth ? { 'scuba_diving:maxdepth': String(element.depth) } : {}) } }] : [],
    others: Object.entries(lines)
      .filter(([, line]) => line)
      .map(([id, { metres, name, source }]) => ({ id, source, source_id: `${source}_${id.at(-1)}`, name, ...north(metres), page: 'https://data.example/q', read_at: '2026-12-30' })),
    results: [...results.values()],
    regions: REGIONS,
    answers: { samePlace: answers, position: new Map(), leaveOut: new Map(), website: new Map() },
  });
  return { pick, now, changes, inputs };
};

test('no history of changes stops a run, makes it write twice, or loses a person’s word', () => {
  for (let seed = 1; seed <= HISTORIES; seed += 1) {
    const { pick, now, changes, inputs } = world(random(seed));
    let made = 0;
    let state = emptyState();
    const told = [];
    /** What the admin gave each place: field → value. */
    const persons = new Map();
    const run = () => {
      const plan = decide(inputs(), state, () => `new-${(made += 1)}`).plan;
      state = stateAfter(plan, state, now());
      return plan;
    };
    try {
      for (let i = 0; i <= CHANGES; i += 1) {
        run();
        for (const [id, fields] of persons) {
          for (const [field, value] of Object.entries(fields)) assert.deepEqual(state.places.get(id).values[field], value, `the admin’s ${field} is lost`);
        }
        // A second change of OpenStreetMap's to a field this run filed is filed by the next one (README), so
        // the second run may still file; it writes nothing else, and the third nothing at all.
        const second = run();
        assert.deepEqual([second.inserts, second.updates, second.layers, second.forgets], [[], [], [], []], 'the second run writes places');
        assert.ok(second.suggestions.length > 0 || second.provenance.length === 0, 'the second run writes provenance');
        const third = run();
        assert.deepEqual([third.inserts, third.updates, third.provenance, third.layers, third.suggestions], [[], [], [], [], []], 'the third run writes');
        const researchRows = [...state.provenance.values()].filter(({ source }) => source === 'research').map((row) => row.place_id);
        assert.equal(new Set(researchRows).size, researchRows.length, 'two research rows of one place');

        const places = [...state.places];
        if (places.length > 0 && pick(true, false, false)) {
          const [id, { values }] = pick(...places);
          // Values no source ever gives, so the sources cannot come round to one by chance.
          const [field, value] = pick(['name', 'The Right Stone'], ['max_depth_m', 33], ['location', { latitude: 35.95, longitude: 14.51 }]);
          values[field] = value;
          persons.set(id, { ...persons.get(id), [field]: value });
          told.push(`the admin sets ${field}`);
        } else {
          const what = pick(...Object.keys(changes));
          changes[what]();
          told.push(what);
        }
      }
    } catch (error) {
      error.message = `history ${seed} — ${told.join(' · ')}\n${error.message}`;
      throw error;
    }
  }
});
