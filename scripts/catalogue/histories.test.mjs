// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Random histories of a few places that two sources
// have (#236): mappers, the list, research, the owner and the admin each change something, and the import runs
// after every change. The first run of an import proves little; both reviews of #236 found nearly all they
// found in what a third or a fifth run made of inputs somebody had changed. The histories are the same every
// time (a seed each), and a failure prints its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decide } from './import.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';

const OURS = '01a2c65d-0000-7000-8000-00000000000a';
const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
const REGIONS = [{ id: '019ad000-0000-7000-8000-0000000000a1', name: 'South', countries: ['MT'], areas: [{ box: [35.5, 14, 36.5, 15] }] }];
const HISTORIES = 1500;
const CHANGES = 7;

/** A generator of numbers from 0 to 1, the same ones for the same seed (mulberry32). */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
const north = (metres) => ({ lat: 35.9 + metres / 111_195, lon: 14.5 });

/** The sources of one history and what may happen to them. A change that says so may move no value of a place. */
const world = (next) => {
  const pick = (...options) => options[Math.floor(next() * options.length)];
  let day = Date.parse('2026-12-01T12:00:00Z');
  const now = () => new Date((day += 86_400_000)).toISOString();
  const elements = new Map();
  const lines = new Map();
  const results = new Map();
  const answers = new Map();
  const positions = new Map();
  let made = 0;
  const told = () => ({ at: now() });
  const draw = (over) => {
    made += 1;
    elements.set(`node/${made}`, { id: made, metres: pick(0, 150, 1100), name: pick('Kelpstone', 'Kelpstone', 'Stone Gate'), tags: { sport: 'scuba_diving' }, ...over });
  };
  const research = (key = '') => {
    const line = lines.get(key.slice('site:'.length));
    const name = (line ?? elements.get(key.slice('osm:'.length)))?.name;
    if (name === undefined) return;
    results.set(
      key,
      result({
        key,
        osm: { id: null, name, ...north(0), tags: line ? {} : { name, sport: 'scuba_diving' } },
        researched_at: now(),
        verdict: pick('verified', 'verified', 'verified', 'unclear', 'no'),
        notice: pick(null, null, null, 'prohibited'),
        compact: { ...result().compact, name: pick(null, null, 'Kelp Stone'), max_depth_m: pick(null, 16, 30), alt_names: pick([], ['Old Stone']) },
      }),
    );
  };
  const keys = () => [...[...elements.keys()].map((id) => `osm:${id}`), ...[...lines.keys()].map((id) => `site:${id}`)];
  draw();
  if (next() < 0.3) draw({ tags: { historic: 'wreck' } });
  lines.set(OURS, { metres: 0, name: 'Kelpstone', source: 'wikidata', number: 1 });
  if (next() < 0.3) lines.set(SECOND, { metres: pick(60, 1150), name: 'Kelpstone', source: 'fknms', number: 2 });
  for (const key of keys()) if (next() < 0.8) research(key);

  const one = (map) => map.get(pick(...map.keys()));
  const changes = {
    'a mapper moves an element': () => Object.assign(one(elements) ?? {}, { metres: pick(0, 150, 300, 1100) }),
    'a mapper renames an element': () => Object.assign(one(elements) ?? {}, { name: pick('Kelpstone', 'Stone Gate', 'Gate of Stone') }),
    'a mapper gives a depth': () => Object.assign(one(elements)?.tags ?? {}, { 'scuba_diving:maxdepth': pick('10', '20') }),
    'a mapper redraws an element': () => {
      const [id, element] = pick(...elements, ['none', null]);
      if (element === null) return;
      elements.delete(id);
      draw({ ...element, id: made + 1, metres: element.metres + pick(0, 20, 1000) });
    },
    'a mapper adds an element': () => draw(),
    'a mapper deletes an element': () => elements.delete(pick(...elements.keys())),
    'the list moves a pin': () => Object.assign(one(lines) ?? {}, { metres: pick(0, 40, 500) }),
    'the list puts a source right': () => {
      made += 1;
      Object.assign(one(lines) ?? {}, { source: pick('wikidata', 'submersion'), number: made });
      return 'moves nothing';
    },
    'a line leaves': () => lines.delete(pick(...lines.keys())) && lines.size === 0 && 'moves nothing',
    'a line comes back': () => lines.has(OURS) || lines.set(OURS, { metres: 0, name: 'Kelpstone', source: 'wikidata', number: 1 }),
    'a place is researched': () => research(pick(...keys())),
    'a result is taken out': () => results.delete(pick(...results.keys())),
    'the owner answers': () => {
      const [id, key] = [pick(...lines.keys()), `osm:${pick(...elements.keys())}`];
      if (id && key !== 'osm:undefined') answers.set(`${id} ${key}`, { id, key, answer: pick('yes', 'yes', 'no'), pin: pick('ours', 'osm'), ...told() });
    },
    'the owner says where a place is': () => {
      const key = pick(...keys());
      if (key) positions.set(key, { key, answer: pick('here', 'here', 'keep', 'unknown'), ...north(pick(700, 2000)), url: 'https://wrecks.example/', ...told() });
    },
  };
  const inputs = () => ({
    elements: [...elements.values()].map(({ id, metres, name, tags }) => ({ type: 'node', id, ...north(metres), tags: { name, ...tags } })),
    others: [...lines].map(([id, { metres, name, source, number }]) => ({ id, source, source_id: `${source}_${number}`, name, ...north(metres), page: 'https://data.example/q', read_at: '2026-12-30' })),
    results: [...results.values()],
    regions: REGIONS,
    answers: { samePlace: answers, position: positions, leaveOut: new Map(), website: new Map() },
  });
  /** Where the owner last put the element, or our line, when no other answer can be about the same place. */
  const pinOf = (key) => (answers.size === 0 && positions.size === 1 && positions.get(key)?.answer === 'here' ? positions.get(key) : null);
  return { pick, now, changes, inputs, pinOf };
};

const isLive = ([, place]) => place.values.status === 'active' && place.deleted_at === null;

/** What the admin does to a live place; what they gave it is remembered in `persons`, field → value. */
const byAdmin = {
  edits: ({ pick, state, persons }) => {
    const [id, { values }] = pick(...[...state.places].filter(isLive));
    // Values no source ever gives, so the sources cannot come round to one by chance.
    const [field, value] = pick(['name', 'The Right Stone'], ['max_depth_m', 33], ['location', { latitude: 35.95, longitude: 14.51 }]);
    values[field] = value;
    persons.set(id, { ...persons.get(id), [field]: value });
  },
  deletes: ({ pick, state, now }) => {
    pick(...[...state.places].filter(isLive))[1].deleted_at = new Date(now());
  },
  merges: ({ pick, state }) => {
    const live = [...state.places].filter(isLive);
    const [from, into] = [pick(...live), pick(...live)];
    // A place others were merged into is merged no further (`merge_place`, file 10).
    if (from === into || [...state.places.values()].some((place) => place.merged_into === from[0])) return;
    from[1].merged_into = into[0];
    from[1].values.status = 'merged';
  },
  marks: ({ pick, state, now }) => state.marks.set(pick(...[...state.places].filter(isLive))[0], [now()]),
};

const valuesIn = (state) => new Map([...state.places].map(([id, { values }]) => [id, structuredClone(values)]));

test('no history of changes stops a run, makes it write twice, or loses what a person decided', () => {
  for (let seed = 1; seed <= HISTORIES; seed += 1) {
    const { pick, now, changes, inputs, pinOf } = world(random(seed));
    const persons = new Map();
    const told = [];
    let state = emptyState();
    let made = 0;
    let movesNothing = false;
    const run = () => {
      const plan = decide(inputs(), state, () => `new-${(made += 1)}`).plan;
      state = stateAfter(plan, state);
      return plan;
    };
    try {
      for (let i = 0; i <= CHANGES; i += 1) {
        const [before, passes] = [valuesIn(state), new Map(state.details)];
        const plan = run();
        for (const [id, fields] of persons) {
          for (const [field, value] of Object.entries(fields)) assert.deepEqual(state.places.get(id).values[field], value, `the admin’s ${field} is lost`);
        }
        for (const { source, source_id: sourceId, place_id: id } of state.provenance.values()) {
          const pin = source === 'osm' ? pinOf(`osm:${sourceId}`) : null;
          const place = state.places.get(id);
          if (pin === null || !isLive([id, place]) || persons.get(id)?.location !== undefined) continue;
          assert.deepEqual(place.values.location, { latitude: pin.lat, longitude: pin.lon }, 'the pin the owner confirmed is lost');
        }
        if (movesNothing) {
          for (const { id, values } of plan.updates) assert.deepEqual({ ...values, source: '' }, { ...before.get(id), source: '' }, 'a place changed for nothing');
        }
        for (const { siteId, details } of plan.layers) {
          const stored = passes.get(siteId)?.researched_at;
          const isJoin = plan.listed.joined.some(({ id }) => id === siteId);
          if (stored && details && !isJoin) assert.ok(new Date(details.researched_at) >= new Date(stored), 'an older pass took over');
        }
        // A second change of OpenStreetMap's to a field this run filed is filed by the next one (README), so
        // the second run may still file; it writes nothing else, and the third nothing at all.
        const second = run();
        assert.deepEqual([second.inserts, second.updates, second.layers, second.forgets, second.marks], [[], [], [], [], []], 'the second run writes places');
        assert.ok(second.suggestions.length > 0 || second.provenance.length === 0, 'the second run writes provenance');
        const third = run();
        assert.deepEqual([third.inserts, third.updates, third.provenance, third.layers, third.suggestions], [[], [], [], [], []], 'the third run writes');
        for (const source of ['research', 'osm', 'owner']) {
          const places = [...state.provenance.values()].filter((row) => row.source === source).map((row) => row.place_id);
          assert.equal(new Set(places).size, places.length, `two ${source} rows of one place`);
        }

        movesNothing = false;
        if ([...state.places].some(isLive) && pick(true, false, false)) {
          const what = pick(...Object.keys(byAdmin));
          byAdmin[what]({ pick, state, persons, now });
          told.push(`the admin ${what}`);
        } else {
          const what = pick(...Object.keys(changes));
          movesNothing = changes[what]() === 'moves nothing';
          told.push(what);
        }
      }
    } catch (error) {
      error.message = `history ${seed} — ${told.join(' · ')}\n${error.message}`;
      throw error;
    }
  }
});
