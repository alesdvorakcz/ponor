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

// What the faults found so far were made of comes up three times as often as the rest.
const OFTEN = ['the owner says where a place is', 'the owner answers', 'the owner says two are one', 'the owner leaves one out', 'a result is taken out', 'a place is researched', 'a mapper adds an element', 'a mapper redraws an element'];
const isLive = ([, place]) => place.values.status === 'active' && place.deleted_at === null;

/** The sources of one history and what may happen to them. A change that says so may move no value of a place. */
const world = (next) => {
  const pick = (...options) => options[Math.floor(next() * options.length)];
  let day = Date.parse('2026-12-01T12:00:00Z');
  const now = () => new Date((day += 86_400_000)).toISOString();
  const elements = new Map();
  const gone = new Map();
  const lines = new Map();
  const results = new Map();
  const answers = new Map();
  const positions = new Map();
  const onePlace = new Map();
  const leaveOut = new Map();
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
        verdict: pick('verified', 'verified', 'unclear', 'unclear', 'no'),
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
  const remove = (id) => {
    if (elements.has(id)) gone.set(id, elements.get(id));
    elements.delete(id);
  };
  const changes = {
    'a mapper moves an element': () => Object.assign(one(elements) ?? {}, { metres: pick(0, 150, 300, 1100) }),
    'a mapper renames an element': () => Object.assign(one(elements) ?? {}, { name: pick('Kelpstone', 'Stone Gate', 'Gate of Stone') }),
    'a mapper gives a depth': () => Object.assign(one(elements)?.tags ?? {}, { 'scuba_diving:maxdepth': pick('10', '20') }),
    'a mapper redraws an element': () => {
      const [id, element] = pick(...elements, ['none', null]);
      if (element === null) return;
      remove(id);
      draw({ ...element, id: made + 1, metres: element.metres + pick(0, 20, 1000) });
    },
    'a mapper adds an element': () => draw(),
    'a mapper deletes an element': () => remove(pick(...elements.keys())),
    'an element comes back': () => {
      const id = pick(...gone.keys());
      if (id) elements.set(id, gone.get(id));
      gone.delete(id);
    },
    'the list moves a pin': () => Object.assign(one(lines) ?? {}, { metres: pick(0, 40, 500) }),
    'the list puts a source right': () => {
      made += 1;
      Object.assign(one(lines) ?? {}, { source: pick('wikidata', 'submersion'), number: made });
      return 'moves nothing';
    },
    'a line leaves': () => lines.delete(pick(...lines.keys())) && lines.size === 0 && 'moves nothing',
    'a line comes back': () => lines.has(OURS) || lines.set(OURS, { metres: 0, name: 'Kelpstone', source: 'wikidata', number: 1 }),
    'another line has the source’s id a line had': () => {
      const isFree = ![...lines.values()].some(({ source, number }) => source === 'wikidata' && number === 1);
      if (isFree && !lines.has(SECOND)) lines.set(SECOND, { metres: 1150, name: 'Kelpstone', source: 'wikidata', number: 1 });
    },
    'a place is researched': () => research(pick(...keys())),
    'a result is taken out': () => results.delete(pick(...results.keys())),
    'the owner answers': () => {
      const [id, key] = [pick(...lines.keys()), `osm:${pick(...elements.keys())}`];
      if (id && key !== 'osm:undefined') answers.set(`${id} ${key}`, { id, key, answer: pick('yes', 'yes', 'no'), pin: pick('ours', 'osm'), ...told() });
    },
    'the owner says where a place is': () => {
      const key = pick(...keys());
      if (key) positions.set(key, { key, answer: pick('here', 'here', 'moved', 'keep', 'unknown'), ...north(pick(700, 2000)), url: 'https://wrecks.example/', ...told() });
    },
    'the owner says two are one': () => {
      const all = [...elements.keys(), ...gone.keys()].map((id) => `osm:${id}`);
      const [key, into] = [pick(...all), pick(...all)];
      if (key && into && key !== into) onePlace.set([key, into].sort().join(' '), { key, into, answer: pick('yes', 'yes', 'yes', 'no'), ...told() });
    },
    'the owner leaves one out': () => {
      const key = pick(...keys());
      if (key) leaveOut.set(key, { key, answer: pick('yes', 'no'), ...told() });
    },
  };
  const inputs = () => ({
    elements: [...elements.values()].map(({ id, metres, name, tags }) => ({ type: 'node', id, ...north(metres), tags: { name, ...tags } })),
    others: [...lines].map(([id, { metres, name, source, number }]) => ({ id, source, source_id: `${source}_${number}`, name, ...north(metres), page: 'https://data.example/q', read_at: '2026-12-30' })),
    results: [...results.values()],
    regions: REGIONS,
    answers: { samePlace: answers, onePlace, position: positions, leaveOut, website: new Map() },
  });
  return { pick, now, changes, inputs };
};

/**
 * What every place has to say after a run, worked out from all that ever happened to it rather than from what
 * the run saw: its pin is where the last answer puts it, else where its source had it last; its word is that of
 * the pass it shows, or `verified` where an answer about its position is newer than that pass.
 */
const promises = () => {
  const placeOf = new Map(); // a place's key → the place
  const pinOf = new Map(); // a place's key → the last latitude its source gave
  const verdictOf = new Map(); // when a pass was made → what it says
  return {
    note: ({ elements, others, results }, state) => {
      for (const { id, lat } of elements) pinOf.set(`osm:node/${id}`, lat);
      for (const { id, lat } of others) pinOf.set(`site:${id}`, lat);
      for (const { researched_at: made, verdict } of results) verdictOf.set(new Date(made).getTime(), verdict);
      for (const { source, source_id: sourceId, place_id: id, last_values: last } of state.provenance.values()) {
        if (source === 'osm') placeOf.set(`osm:${sourceId}`, id);
        else if (last.our_id) placeOf.set(`site:${last.our_id}`, id);
      }
    },
    check: ({ answers }, state, isLeftOut, unused) => {
      const lastOf = (id) => (state.places.get(id)?.merged_into ? lastOf(state.places.get(id).merged_into) : id);
      const yeses = [...answers.onePlace.values()].filter(({ answer }) => answer === 'yes');
      for (const { key, into } of yeses) {
        if (unused.some(({ sourceId, newSourceId, why }) => why.includes('would not be shown') && `osm:${sourceId} osm:${newSourceId}`.replaceAll('osm:site:', 'site:') === `${key} ${into}`)) continue;
        const [one, other] = [placeOf.get(key), placeOf.get(into)];
        if (one === undefined || other === undefined || [one, other].some((id) => lastOf(id) !== id)) continue;
        assert.ok(one === other || ![one, other].every((id) => isLive([id, state.places.get(id)])), `${key} and ${into} are one, and both are shown`);
      }
      const twins = new Set(yeses.flatMap(({ key, into }) => [placeOf.get(key), placeOf.get(into)]));
      for (const [id, place] of state.places) {
        const keys = [...placeOf].filter(([, at]) => at === id).map(([key]) => key);
        const lastWord = keys.map((key) => answers.leaveOut.get(key)).filter((row) => row !== undefined).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
        if (lastWord?.answer === 'yes') assert.ok(!isLive([id, place]), `${id} is no dive site by the owner's word, and it is shown`);
        // A place that took the word about another in is for the tests by example (one-place.test.mjs).
        if (!isLive([id, place]) || isLeftOut(id) || twins.has(id)) continue;
        const positions = keys.map((key) => answers.position.get(key)).filter((row) => row !== undefined);
        const same = [...answers.samePlace.values()].filter((row) => keys.includes(`site:${row.id}`) && keys.includes(row.key));
        const element = [...state.provenance.values()].find(({ source, place_id: at }) => source === 'osm' && at === id)?.source_id;
        const lead = element === undefined ? pinOf.get(keys[0]) : pinOf.get(`osm:${element}`);
        const told = [
          ...same.map(({ id: ours, pin, at }) => ({ at, pin: pin === 'ours' ? pinOf.get(`site:${ours}`) : lead })),
          ...positions.map(({ key, answer, lat, at }) => ({ at, pin: ['here', 'moved'].includes(answer) ? lat : key.startsWith('site:') ? pinOf.get(key) : lead })),
        ].sort((a, b) => a.at.localeCompare(b.at));
        // One taken back says nothing, and what stands then is for the tests by example.
        if (!same.some(({ answer }) => answer === 'no') && !positions.some(({ answer }) => answer === 'unknown')) {
          assert.ok(Math.abs(place.values.location.latitude - (told.at(-1)?.pin ?? lead)) < 1e-7, `the pin of ${id} is not where the last answer has it`);
        }
        const made = state.details.get(id)?.researched_at;
        const verdict = made === undefined ? undefined : verdictOf.get(new Date(made).getTime());
        const isTold = positions.some(({ answer, at }) => !['unknown', 'moved'].includes(answer) && new Date(at) >= new Date(made));
        const word = verdict === undefined || verdict === 'no' ? null : isTold ? 'verified' : verdict;
        assert.equal(place.values.research, word, `the word of ${id}`);
      }
    },
  };
};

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
    const { pick, now, changes, inputs } = world(random(seed));
    const { note, check } = promises();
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
        const isMerged = (id) => [...state.places].some(([from, place]) => place.merged_into && [from, place.merged_into].includes(id));
        note(inputs(), state);
        check(inputs(), state, (id) => persons.get(id)?.location !== undefined || isMerged(id), plan.listed.answersUnused);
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
        assert.deepEqual([second.inserts, second.updates, second.layers, second.forgets, second.marks, second.merges], [[], [], [], [], [], []], 'the second run writes places');
        assert.ok(second.suggestions.length > 0 || second.provenance.length === 0, 'the second run writes provenance');
        const third = run();
        assert.deepEqual([third.inserts, third.updates, third.provenance, third.layers, third.suggestions, third.merges], [[], [], [], [], [], []], 'the third run writes');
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
          const what = pick(...Object.keys(changes), ...OFTEN, ...OFTEN);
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
