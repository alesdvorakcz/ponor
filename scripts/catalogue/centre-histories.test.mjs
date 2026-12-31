// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Random histories of two dive centres and the two sites they
// go to (#236), as histories.test.mjs has them of sites: mappers, research, the owner and the admin each change
// something, the import runs after every change, and each centre is held to what it has to say, worked out
// from all that ever happened to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { noAnswers } from './answers.mjs';
import { decide } from './import.mjs';
import { centreFact, centreResult, centreSite, deadWebsite, emptyState, stateAfter } from './testing.mjs';

const HISTORIES = 1500;
const CHANGES = 9;
const AT = { lat: 35.9, lon: 14.5 };
const SITES = [1, 2];
const CENTRES = [5, 6];
const NAMES = { 1: 'Kelp Reef', 2: 'Kelp Wall' };

/** A generator of numbers from 0 to 1, the same ones for the same seed (mulberry32). */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

const hostIn = (address) => new URL(address).host;
const isLive = (place) => place.deleted_at === null && place.values.status !== 'merged';

/** The sources of one history. Every value says who gave it: `osm`, `web` (research) or `person`. */
const world = (next) => {
  const pick = (...options) => options[Math.floor(next() * options.length)];
  let day = Date.parse('2026-12-01T12:00:00Z');
  let n = 0;
  const now = () => new Date((day += 86_400_000)).toISOString();
  const value = (whose) => `${whose} ${(n += 1)}`;
  const url = (whose) => `https://${whose}${(n += 1)}.example/`;
  const elements = new Map();
  const results = new Map();
  const answers = noAnswers();
  const linked = new Map(SITES.map((site) => [site, true]));
  const research = (id) => {
    const website = elements.get(id)?.website ?? null;
    // Often the website of the pass before, or another page of it.
    const last = results.get(id)?.facts.find(({ field }) => field === 'website')?.value;
    const found = pick(last, last && `${last}en/`, url('web'), null) ?? null;
    results.set(
      id,
      centreResult({
        key: `osm:node/${id}`,
        researched_at: now(),
        website_proof: found === null ? 'held' : pick('contact', 'name', 'name'),
        signs: [...(website !== null && pick(true, false) ? [deadWebsite(website)] : []), ...(last && last !== found && pick(true, false, false) ? [deadWebsite(last)] : [])],
        facts: [
          ...(found === null ? [] : [centreFact('website', found)]),
          ...(pick(true, true, false) ? [centreFact('phone', value('web'))] : []),
          ...pick(['nitrox'], ['nitrox', 'boat'], []).map((service) => centreFact('services', service)),
        ],
        sites: SITES.filter(() => pick(true, true, false)).map((site) => centreSite(NAMES[site], { goes_there: pick(true, true, true, false) })),
      }),
    );
  };
  for (const id of CENTRES) {
    elements.set(id, { website: pick(null, url('osm')), phone: pick(null, value('osm')), rental: pick(true, false) });
    if (next() < 0.7) research(id);
  }
  const gone = new Map();
  const changes = {
    'a mapper gives or takes a phone': () => Object.assign(elements.get(pick(...CENTRES)) ?? {}, { phone: pick(null, value('osm')) }),
    'a mapper gives or takes a website': () => Object.assign(elements.get(pick(...CENTRES)) ?? {}, { website: pick(null, url('osm')) }),
    'a mapper changes the services': () => Object.assign(elements.get(pick(...CENTRES)) ?? {}, { rental: pick(true, false) }),
    'a mapper deletes a centre': () => {
      const id = pick(...elements.keys());
      if (id) gone.set(id, elements.get(id));
      elements.delete(id);
    },
    'a deleted centre comes back': () => {
      const id = pick(...gone.keys());
      if (id) elements.set(id, gone.get(id));
      gone.delete(id);
    },
    'a centre is researched': () => research(pick(...CENTRES)),
    'a result is taken out': () => results.delete(pick(...results.keys())),
    'an answer is not in the file': () => answers.leaveOut.delete(`osm:node/${pick(...CENTRES)}`),
    'the owner is asked whether it belongs': () => {
      const key = `osm:node/${pick(...CENTRES)}`;
      answers.leaveOut.set(key, { key, answer: pick('yes', 'no'), at: now() });
    },
    'the owner is asked about its website': () => {
      const result = results.get(pick(...CENTRES));
      const website = result?.facts.find(({ field }) => field === 'website')?.value;
      if (website) answers.website.set(result.key, { key: result.key, url: website, answer: pick('yes', 'yes', 'no'), at: now() });
    },
    'a site is placed, or taken back': () => {
      const site = pick(...SITES);
      linked.set(site, !linked.get(site));
    },
  };
  const inputs = () => ({
    elements: [
      ...SITES.map((id) => ({ type: 'node', id, ...AT, tags: { name: NAMES[id], sport: 'scuba_diving' } })),
      ...[...elements].map(([id, { website, phone, rental }]) => ({
        type: 'node',
        id,
        ...AT,
        tags: { name: `Divers ${id}`, amenity: 'dive_centre', ...(website ? { website } : {}), ...(phone ? { phone } : {}), ...(rental ? { 'scuba_diving:rental': 'yes' } : {}) },
      })),
    ],
    results: [],
    regions: [],
    others: [],
    answers,
    centres: [...results.values()],
    places: SITES.map((site) => ({
      id: `place-${site}`,
      names: [],
      named_by: CENTRES.map((id) => ({ centre: `osm:node/${id}`, name: NAMES[site] })),
      area: [],
      status: linked.get(site) ? 'linked' : 'open',
      link: linked.get(site) ? { key: `osm:node/${site}` } : null,
      not: [],
    })),
  });
  return { pick, now, value, changes, inputs };
};

const forgetEmpty = (state, persons) => {
  for (const [id, fields] of persons) for (const [field, given] of Object.entries(fields)) if (given === null && saidOf(state, id, field).length === 0) delete fields[field];
};

/** What the import last heard a source, research or the owner say of a centre's field, whoever's counts. */
const saidOf = (state, id, field) => [...state.provenance.values()].filter((row) => row.place_id === id).map((row) => row.last_values[field] ?? null).filter((one) => one !== null);

/**
 * What the admin does to a centre. Remembered in `persons`: centre → field → value. An empty field is a person's
 * only while somebody says otherwise: emptied where nobody gives anything, it is as if nobody had touched it.
 */
const byAdmin = {
  edits: ({ pick, value, state, persons }) => {
    const [id, { values }] = pick(...[...state.places].filter(([, place]) => place.table === 'dive_centers' && isLive(place)));
    const [field, given] = pick(['phone', value('person')], ['phone', null], ['website', `https://${value('person').replace(' ', '')}.example/`], ['services', ['courses']]);
    values[field] = given;
    persons.set(id, { ...persons.get(id), [field]: given });
    forgetEmpty(state, persons);
  },
  links: ({ pick, state }) => {
    const [centre] = pick(...[...state.places].filter(([, place]) => place.table === 'dive_centers' && isLive(place)));
    const [site] = pick(...[...state.places].filter(([, place]) => place.table === 'dive_sites' && isLive(place)));
    const row = { center_id: centre, site_id: site, origin: 'person', removed_at: pick(null, 'then'), evidence: {} };
    state.links = [...state.links.filter((one) => one.center_id !== centre || one.site_id !== site), row];
  },
  merges: ({ pick, state }) => {
    const table = pick('dive_centers', 'dive_sites');
    const live = [...state.places].filter(([, place]) => place.table === table && isLive(place));
    if (live.length < 2) return;
    const [[from, place], [into]] = pick(live, [...live].reverse());
    place.merged_into = into;
    place.values.status = 'merged';
    const end = table === 'dive_centers' ? 'center_id' : 'site_id';
    // `move_center_site_links`: the survivor's own row stays, but not research's before a person's.
    const pairs = new Map();
    for (const row of [...state.links.filter((one) => one[end] !== from), ...state.links.filter((one) => one[end] === from).map((one) => ({ ...one, [end]: into }))]) {
      const key = `${row.center_id} ${row.site_id}`;
      if (!pairs.has(key) || (row.origin === 'person' && pairs.get(key).origin !== 'person')) pairs.set(key, row);
    }
    state.links = [...pairs.values()];
  },
};

test('no history of changes to a centre makes a run write twice, or lose or invent what it says', () => {
  for (let seed = 1; seed <= HISTORIES; seed += 1) {
    const { pick, now, value, changes, inputs } = world(random(seed));
    const persons = new Map();
    const told = [];
    let state = emptyState();
    let made = 0;
    const lastSeen = new Map(); // a centre's key → its newest result
    const saidLast = new Map(); // a centre's key → the last the owner said of its belonging
    const run = () => {
      const plan = decide(inputs(), state, () => `new-${(made += 1)}`).plan;
      state = stateAfter(plan, state);
      return plan;
    };
    try {
      for (let i = 0; i <= CHANGES; i += 1) {
        const ownersWord = (id) => [...state.provenance.values()].find((row) => row.source === 'owner' && row.place_id === id)?.last_values.website;
        const given = new Map([...state.places.keys()].map((id) => [id, ownersWord(id)]));
        const before = { places: new Map([...state.places].map(([id, { values }]) => [id, { ...values }])), links: state.links };
        const plan = run();
        const { answers, centres, elements } = inputs();
        for (const result of centres) lastSeen.set(result.key, result);
        assert.doesNotMatch(JSON.stringify(plan.suggestions), /web \d|\/web\d|nitrox|boat/, 'research’s word went into the queue');

        const placeOf = (key) => {
          const id = state.provenance.get(key)?.place_id;
          return state.places.get(id)?.merged_into ?? id;
        };
        const isMerged = (id) => [...state.places].some(([from, place]) => place.merged_into && [from, place.merged_into].includes(id));
        const provenBy = (result, key) => {
          const answer = answers.website.get(key);
          const isAbout = answer !== undefined && result.facts.some(({ field, value: given }) => field === 'website' && hostIn(given) === hostIn(answer.url));
          return isAbout ? answer.answer === 'yes' : ['held', 'contact'].includes(result.website_proof);
        };
        for (const id of CENTRES) {
          const key = `osm:node/${id}`;
          const place = state.places.get(state.provenance.get(key)?.place_id);
          if (place === undefined || !isLive(place)) continue;
          const [placeId, result, leaveOut] = [state.provenance.get(key).place_id, lastSeen.get(key), answers.leaveOut.get(key)];
          if (leaveOut !== undefined) saidLast.set(key, leaveOut.answer);
          assert.equal(place.values.status, saidLast.get(key) === 'yes' ? 'hidden' : 'active', `${key} is shown or hidden`);
          const website = answers.website.get(key);
          if (given.get(placeId) && website?.answer === 'yes' && !result?.signs.some(({ url }) => hostIn(url) === hostIn(website.url))) {
            assert.ok(ownersWord(placeId), 'the owner’s yes to a website is lost');
          }
          const by = persons.get(placeId) ?? {};
          for (const [field, given] of Object.entries(by)) assert.deepEqual(place.values[field], given, `the admin’s ${field} is lost`);
          const isRead = centres.some((one) => one.key === key);
          const facts = result !== undefined && provenBy(result, key) ? result.facts : [];
          const mapped = elements.find((one) => one.id === id)?.tags;
          for (const field of ['phone', 'website'].filter((one) => !(one in by))) {
            const held = place.values[field];
            const web = facts.find((one) => one.field === field)?.value ?? null;
            const was = before.places.get(placeId)?.[field] ?? null;
            if (field === 'phone' && String(was).includes('web')) {
              assert.equal(held, isRead ? (web ?? mapped?.phone ?? (mapped ? null : held)) : was, `${key} had research’s phone, and it is not what its pages say now`);
            }
            if (isRead && String(held).includes('web')) {
              const isOwners = field === 'website' && answers.website.get(key)?.answer === 'yes' && answers.website.get(key).url === held;
              if (field === 'website' && isOwners) continue;
              assert.ok(held === web || isOwners, `${key} has ${held}, which its pages do not say`);
            }
            if (isRead && mapped && held === null) assert.deepEqual([mapped[field] ?? null, web], [null, null], `${key} has no ${field}, and somebody gives one`);
          }
        }

        for (const row of before.links) {
          const now = state.links.find((one) => one.center_id === row.center_id && one.site_id === row.site_id);
          if (row.origin === 'person') assert.deepEqual(now, row, 'a person’s link is lost');
          else if (!centres.some(({ key }) => row.evidence.centres.includes(key))) assert.ok(now, 'a link went though its result was only taken out');
        }
        const pairs = state.links.map((row) => `${row.center_id} ${row.site_id}`);
        assert.equal(new Set(pairs).size, pairs.length, 'one link twice');
        const wanted = new Map();
        for (const result of centres) {
          const centre = placeOf(result.key);
          if (centre === undefined) continue;
          for (const site of result.sites) {
            const [index] = SITES.filter((one) => NAMES[one] === site.name);
            const isLinked = inputs().places.find(({ id }) => id === `place-${index}`).status === 'linked';
            if (site.goes_there && isLinked && answers.leaveOut.get(result.key)?.answer !== 'yes' && provenBy(result, result.key) && state.places.get(centre).values.status === 'active') wanted.set(`${centre} ${placeOf(`osm:node/${index}`)}`, result.key);
          }
        }
        const persons_ = new Set(state.links.filter(({ origin }) => origin === 'person').map((row) => `${row.center_id} ${row.site_id}`));
        for (const pair of wanted.keys()) assert.ok(pairs.includes(pair), 'a link is missing');
        for (const row of state.links) {
          const pair = `${row.center_id} ${row.site_id}`;
          if (persons_.has(pair)) continue;
          const isReadNow = centres.some(({ key }) => row.evidence.centres.includes(key));
          if (isReadNow && !isMerged(row.center_id) && !isMerged(row.site_id)) assert.ok(wanted.has(pair), 'a link nobody gives');
        }

        forgetEmpty(state, persons);
        const second = run();
        assert.deepEqual([second.inserts, second.updates, second.provenance, second.suggestions, second.links.centers], [[], [], [], [], []], 'the second run writes');

        if (pick(true, false, false)) {
          const what = pick(...Object.keys(byAdmin));
          if ([...state.places.values()].some((place) => place.table === 'dive_centers' && isLive(place))) byAdmin[what]({ pick, value, state, persons, now });
          told.push(`the admin ${what}`);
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
