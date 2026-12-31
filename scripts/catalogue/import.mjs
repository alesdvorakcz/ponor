#!/usr/bin/env node
// The catalogue import (#76 step 3): OpenStreetMap's dive sites and centres, the dive sites other sources
// have (#236), the research results in `ponor-research`, and its region list, into the project's catalogue —
// through `catalogue_provenance`, so a place keeps its id across every run. scripts/catalogue/README.md says how to run it and what
// it decides; DESIGN.md §5 says why.
//
//   node --env-file=<file> scripts/catalogue/import.mjs [--input overpass.json] [--repo DIR] [--write]
//
// Without --write it prints what it would do and writes nothing.
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import pg from 'pg';
import { uuidv7 } from 'uuidv7';

import { classifyOsmTags, displayName, isNamedWreck } from '../osm/classify.mjs';
import { loadOverpass, position, runtimeError } from '../osm/overpass.mjs';
import { readPlaces } from '../research/leads.mjs';
import { repoPaths, researchRepo } from '../research/paths.mjs';
import { noAnswers, readAnswers } from './answers.mjs';
import { besideOsm, fromSources, isOver, keyOf } from './beside.mjs';
import { readCentreResults, withCentres } from './centres.mjs';
import { countryAt } from './country.mjs';
import { applyImport, connectionConfig, readState } from './db.mjs';
import { isCountryCode } from './fields.mjs';
import { catalogueAfter, planLinks, wantedLinks } from './links.mjs';
import { readOthers, withPage } from './others.mjs';
import { decideTwins, merged, saidOfAll, saidOfTwins, withoutTwins } from './one-place.mjs';
import { planImport } from './plan.mjs';
import { planRegions, readRegions, regionAt, regionRefsAfter } from './regions.mjs';
import { readResults } from './research.mjs';
import { describeError, formatSummary } from './summary.mjs';
import { foundValues, osmValues, otherValues, ownNameIn, researchValues, restated } from './values.mjs';

/** Why an Overpass answer must not be imported, or null. A partial answer would look like vanished places. */
export const checkOverpass = (data) => {
  const stopped = runtimeError(data);
  if (stopped) return `Overpass stopped the query: ${stopped}`;
  if (!Array.isArray(data?.elements) || data.elements.length === 0) return 'Overpass returned no elements';
  return null;
};

/** The site a result is of: OpenStreetMap's (`node/1`), or by our own id one of another source (#236) or a place a diver added (#148). */
const osmIdOf = (result) => (result.key.startsWith('osm:') ? result.key.slice('osm:'.length) : null);
const ownIdOf = (result) => (result.key.startsWith('site:') ? result.key.slice('site:'.length) : null);

/**
 * Every named, positioned OSM dive place with what each source says about it (plan.mjs' input), and the
 * places of the list of other sources (`others`, others.mjs) the same way.
 * Research covers sites: a result whose element is not a site (gone, or retagged as a centre) is listed.
 * A named wreck that is no candidate by its tags is one once it has a result (#236). `unread` are the ones
 * without: a run takes one only where the catalogue holds it, so its result was taken out to be made again.
 * A site's region is the one its position lies in; research may name another (`overlay`).
 * `ownIds` are the places divers added that have a result, and the ids of the list, for `readState` to read
 * as well.
 */
export const buildDesired = (elements, results, regions, others = []) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const byOurId = new Map(results.filter((res) => ownIdOf(res) !== null).map((res) => [ownIdOf(res), res]));
  const bySourceId = new Map(results.filter((res) => osmIdOf(res) !== null).map((res) => [osmIdOf(res), res]));
  const desired = [];
  const unread = [];
  const skipped = { unnamed: 0, noPosition: 0 };
  const used = new Set();
  for (const element of elements) {
    const tags = element.tags ?? {};
    let kind = classifyOsmTags(tags);
    const wreckByName = kind === 'skip' && isNamedWreck(tags);
    if (wreckByName) kind = 'wreck_candidate';
    if (kind === 'skip') continue;
    if (wreckByName && !bySourceId.has(`${element.type}/${element.id}`) && (position(element) === null || displayName(tags).trim() === '')) continue;
    if (displayName(tags) === null || displayName(tags).trim() === '') {
      skipped.unnamed += 1;
      continue;
    }
    if (position(element) === null) {
      skipped.noPosition += 1;
      continue;
    }
    const { table, sourceId, values, ownName } = osmValues(element, kind);
    const res = table === 'dive_sites' ? bySourceId.get(sourceId) : undefined;
    if (res !== undefined) used.add(sourceId);
    if (table === 'dive_sites') values.region_id = regionAt(regions, values.location, values.country);
    (wreckByName && res === undefined ? unread : desired).push({
      table,
      sourceId,
      kind,
      osm: values,
      research: res === undefined ? null : researchValues(res, regionIds, values, ownName).values,
      result: res ?? null,
      ownName,
    });
  }
  const listed = others.map((other) => {
    const res = byOurId.get(other.id);
    const result = res === undefined ? null : withPage(res, other);
    const values = otherValues(other, result);
    values.region_id = regionAt(regions, values.location, values.country);
    return {
      table: 'dive_sites',
      source: other.source,
      sourceId: other.source_id,
      kind: 'other',
      id: other.id,
      osm: values,
      research: result === null ? null : researchValues(result, regionIds, values).values,
      result,
      ownName: null,
      from: other,
    };
  });
  const onTheList = new Set(others.map(({ id }) => id));
  return {
    desired,
    unread,
    others: listed,
    skipped,
    researchWithoutSite: [...bySourceId.keys()].filter((sourceId) => !used.has(sourceId)),
    noCountry: desired.filter((want) => want.osm.country === null).length,
    ownIds: [...new Set([...byOurId.keys(), ...onTheList])],
  };
};

/**
 * What only the catalogue can tell of the results (#148), so asked for once it is read:
 *   own      the results of places divers added, with what research says of each
 *   desired  `built.desired`, and the marked sites OpenStreetMap no longer has as sites, planned from its
 *            last values: the admin asked for that research, so it goes in though the element is gone, or
 *            is a centre now (that one is in `built.desired` too, for the plan to list)
 *   notes    what putting the other sources' places beside OpenStreetMap's found (#236), for the plan to list
 * `researchWithoutSite` is then only what has nowhere to go.
 */
export const withState = (built, results, regions, state, answers = noAnswers(), centres = []) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const valuesOf = (result, want) => researchValues(result, regionIds, want.osm, want.ownName).values;
  const researched = new Map([...state.provenance.values()].filter(({ source }) => source === 'research').map((row) => [row.place_id, row]));
  const osmPlaces = [...built.desired, ...built.unread.filter(({ sourceId }) => state.provenance.has(`osm:${sourceId}`))];
  const planned = new Set(osmPlaces.filter((want) => want.table === 'dive_sites').map((want) => want.sourceId));

  // The catalogue's sites whose element is gone, or no longer a site, from its last values. Research of one is
  // loaded where the admin asked for it; the rest are there to be asked about (beside.mjs) and planned only
  // when something is said of them.
  const passes = new Map(results.filter((res) => osmIdOf(res) !== null).map((res) => [osmIdOf(res), res]));
  for (const row of state.provenance.values()) {
    const { source, source_id: sourceId, place_table: table, place_id: id, last_values: last } = row;
    if (source !== 'osm' || table !== 'dive_sites' || planned.has(sourceId)) continue;
    const isMarked = state.marks.has(id);
    const place = state.places.get(id);
    if (!isMarked && (place === undefined || isOver(place))) continue;
    // The country of its own pin: the one it was last given is that of the pin the owner confirmed.
    const country = last.location ? countryAt(last.location.latitude, last.location.longitude) : (last.country ?? null);
    const osm = { ...last, country, region_id: last.location ? regionAt(regions, last.location, country) : null };
    osmPlaces.push({ table, sourceId, kind: 'site', osm, research: null, result: (isMarked ? passes.get(sourceId) : undefined) ?? null, ownName: ownNameIn(last), gone: true });
  }

  const read = osmPlaces.map((want) => {
    const row = state.provenance.get(`osm:${want.sourceId}`);
    if (want.result === null || row === undefined) return want;
    const result = restated(want.result, researched.get(row.place_id)?.last_values.name);
    return result === want.result && !want.gone ? want : { ...want, result, research: valuesOf(result, want) };
  });
  const beside = besideOsm({ desired: read, others: built.others, answers, state, valuesOf });
  const { desired, listed: ofCentres, counts } = withCentres(beside.desired, { results: centres, answers, state });
  const listed = { ...beside.listed, answersUnused: [...beside.listed.answersUnused, ...ofCentres.answersUnused] };

  const ourIds = new Set(built.others.map(({ id }) => id));
  const sourced = fromSources(state);
  const own = [];
  for (const res of results) {
    const id = ownIdOf(res);
    if (id === null || ourIds.has(id) || sourced.has(id)) continue;
    const place = state.places.get(id)?.values;
    if (place === undefined) {
      own.push({ id, research: {}, result: res });
      continue;
    }
    const values = foundValues(res, regionIds, place.name ?? null);
    if (place.location) {
      // A phone with no signal, and the browser, add a place with no country (geocode.ts).
      const country = isCountryCode(place.country) ? place.country : countryAt(place.location.latitude, place.location.longitude);
      values.region_id ??= regionAt(regions, place.location, country);
    }
    own.push({ id, research: values, result: res });
  }
  const placed = new Set(read.filter((want) => want.gone && want.result !== null).map((want) => want.sourceId));
  return {
    desired,
    own,
    researchWithoutSite: built.researchWithoutSite.filter((sourceId) => !placed.has(sourceId)),
    notes: { listed, onTheList: beside.onTheList },
    centres: counts,
  };
};

/** The plan over the catalogue as the merges leave it (`state`), what it was made of, and what a site's key and id are once it is written. */
const planOver = (built, { results, regions, answers, centres, places }, state, newId, twins) => {
  const { desired, own, researchWithoutSite, notes, centres: counts } = withState(built, results, regions, state, answers, centres);
  const lookUp = {
    countryAt: ({ latitude, longitude }) => countryAt(latitude, longitude),
    regionAt: (location, country) => regionAt(regions, location, country),
  };
  const plan = planImport(desired, state, newId, lookUp, own, notes);
  const catalogue = catalogueAfter(state, plan, twins.stands);
  const wanted = wantedLinks({ centres, places, answers, catalogue });
  plan.links = planLinks(wanted, state.links ?? []);
  plan.merges = twins.merges;
  Object.assign(plan.listed, wanted.listed);
  for (const [list, items] of Object.entries(twins.listed)) plan.listed[list] = [...(plan.listed[list] ?? []), ...items];
  return { plan, state, desired, isActive: catalogue.isActive, idOf: (key) => catalogue.idOf(key, 'dive_sites'), built: { ...built, researchWithoutSite, centres: { ...counts, links: [...wanted.links.values()].reduce((sum, sites) => sum + sites.size, 0) } } };
};

/** What a run does, from what `buildDesired` made of the sources and what the catalogue holds. */
export const planBuilt = (sources, { results, regions, answers = noAnswers(), centres = [], places = [] }, held, newId) => {
  // Which of two places the owner says are one stays depends on what the run would make of each; so it is worked
  // out first, and what follows is decided over the catalogue as the merges leave it (one-place.mjs).
  const { onePlace } = answers;
  let wants = onePlace.size === 0 ? [] : withState(sources, results, regions, held, saidOfAll(answers), centres).desired;
  const known = new Set(sources.desired.map(keyOf));
  const named = new Set([...onePlace.values()].flatMap(({ key, into }) => [key, into]));
  const waits = (key) => known.has(key) && named.has(key);
  const without = new Set();
  for (;;) {
    const twins = decideTwins(wants, { onePlace, samePlace: answers.samePlace, known, without, state: held, newId });
    const made = planOver(withoutTwins(sources, twins), { results, regions, answers: saidOfTwins(answers, twins.stands), centres, places }, merged(held, twins.merges), newId, twins);
    // Two made one can change what comes of the place: a line that was kept apart by the other one joins it. Where
    // that leaves nothing to be seen, the two stay as they are: the database merges nothing into a hidden place.
    const lost = twins.groups.filter(({ stays, id, isGuess }) => {
      const now = made.idOf(stays);
      // A place of its own stays that place, also where the run gives it another element; one it was only taken for
      // may be another by now, and so may a new one.
      if (id !== undefined && !isGuess) return !made.isActive(id);
      return !made.isActive(now) || now !== (id ?? twins.ids.get(stays) ?? now);
    });
    // And one that waited for an answer may go in, now that what it could have been is out of its way.
    const heard = new Set(wants.map(keyOf));
    const came = made.desired.filter((want) => waits(keyOf(want)) && !heard.has(keyOf(want)));
    if (lost.length + came.length === 0) return { plan: made.plan, built: made.built, state: made.state };
    for (const { group } of lost) without.add(group);
    wants = [...wants, ...came];
  }
};

/** `planBuilt` from the sources themselves. */
export const decide = ({ elements, results, regions, others, answers, centres, places }, state, newId) =>
  planBuilt(buildDesired(elements, results, regions, others), { results, regions, answers, centres, places }, state, newId);

async function main(argv, env) {
  const write = argv.includes('--write');
  const data = await loadOverpass(argv);
  const stop = checkOverpass(data);
  if (stop) {
    console.error(`${stop}. Nothing was written.`);
    return 1;
  }

  let results;
  let regions;
  let others;
  let answers;
  let answersFile;
  let centres;
  let places;
  try {
    const repo = researchRepo({ argv, env, cwd: process.cwd() });
    // Read as "no research", a wrong folder would insert places research rejected and retire every region.
    if (!existsSync(repo)) throw new Error(`The research repo is not there (${repo}): name it with --repo or PONOR_RESEARCH_DIR`);
    const paths = repoPaths(repo);
    results = readResults(paths.sites);
    regions = readRegions(paths.regions);
    others = readOthers(paths.others);
    answersFile = paths.answers;
    answers = readAnswers(answersFile);
    centres = readCentreResults(paths.centres);
    places = readPlaces(repo);
  } catch (error) {
    console.error(`${error.message}. Nothing was written.`);
    return 1;
  }
  const sources = buildDesired(data.elements, results, regions, others);

  let config;
  try {
    config = connectionConfig(env);
  } catch (error) {
    console.error(`${error.message}. Nothing was written.`);
    return 1;
  }

  const client = new pg.Client(config);
  try {
    await client.connect();
  } catch (error) {
    console.error(`${describeError(error, { connected: false })} Nothing was written.`);
    return 1;
  }
  try {
    const state = await readState(client, sources.ownIds);
    // Without it every *no* would be forgotten, and a join made for want of one cannot be taken back.
    if (!existsSync(answersFile) && [...state.provenance.values()].some(({ source }) => source === 'owner')) {
      throw new Error('answers.jsonl is not in the research repo, and the catalogue holds the owner’s answers.');
    }
    const { plan, built, state: after } = planBuilt(sources, { results, regions, answers, centres, places }, state, uuidv7);
    const regionPlan = planRegions(regions, state.regions, regionRefsAfter(plan, after));
    console.log(
      formatSummary({ plan, regionPlan, built, researchFiles: results.length, osmAsOf: data.osm3s?.timestamp_osm_base ?? null, write }),
    );
    if (write) {
      const written = await applyImport(client, plan, regionPlan);
      const total = written.inserted + written.updated + written.provenance + written.layers + written.suggestions + written.regions + written.links + written.merges;
      console.log(
        total === 0
          ? 'Nothing to write: the catalogue already says what the sources say.'
          : `Written in ${(written.ms / 1000).toFixed(1)} s: ${written.inserted} new places, ${written.updated} updated, ${written.provenance} provenance rows, research layers for ${written.layers} sites, ${written.marks} marks answered, ${written.regions} regions, ${written.links} links of dive centres, ${written.merges} places merged; ${written.suggestions} suggestions filed.`,
      );
    }
    return 0;
  } catch (error) {
    console.error(`${describeError(error, { connected: true })}${error?.outcomeUnknown ? '' : ' Nothing was written.'}`);
    return 1;
  } finally {
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
