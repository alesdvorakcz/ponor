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
import { repoPaths, researchRepo } from '../research/paths.mjs';
import { noAnswers, readAnswers } from './answers.mjs';
import { countryAt } from './country.mjs';
import { applyImport, connectionConfig, readState } from './db.mjs';
import { isCountryCode } from './fields.mjs';
import { readOthers, withPage } from './others.mjs';
import { planImport } from './plan.mjs';
import { planRegions, readRegions, regionAt, regionRefsAfter } from './regions.mjs';
import { readResults } from './research.mjs';
import { matchPlaces } from './same-place.mjs';
import { describeError, formatSummary } from './summary.mjs';
import { betterResult, foundValues, osmValues, otherValues, ownNameIn, researchValues, restated } from './values.mjs';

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
 * A named wreck that is no candidate by its tags is one once it has a result (#236).
 * A site's region is the one its position lies in; research may name another (`overlay`).
 * `ownIds` are the places divers added that have a result, for `readState` to read as well.
 */
export const buildDesired = (elements, results, regions, others = []) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const byOurId = new Map(results.filter((res) => ownIdOf(res) !== null).map((res) => [ownIdOf(res), res]));
  const bySourceId = new Map(results.filter((res) => osmIdOf(res) !== null).map((res) => [osmIdOf(res), res]));
  const desired = [];
  const skipped = { unnamed: 0, noPosition: 0 };
  const used = new Set();
  for (const element of elements) {
    const tags = element.tags ?? {};
    let kind = classifyOsmTags(tags);
    if (kind === 'skip' && isNamedWreck(tags) && bySourceId.has(`${element.type}/${element.id}`)) kind = 'wreck_candidate';
    if (kind === 'skip') continue;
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
    desired.push({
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
    };
  });
  const onTheList = new Set(others.map(({ id }) => id));
  return {
    desired,
    others: listed,
    skipped,
    researchWithoutSite: [...bySourceId.keys()].filter((sourceId) => !used.has(sourceId)),
    noCountry: desired.filter((want) => want.osm.country === null).length,
    ownIds: [...byOurId.keys()].filter((id) => !onTheList.has(id)),
  };
};

/** Whether a place is finished with: deleted, or merged into another. */
const isOver = (place) => (place?.deleted_at ?? null) !== null || place?.values.status === 'merged';

/**
 * The places of the list of other sources put beside OpenStreetMap's (#236): one place where both mean the
 * same (same-place.mjs), and only one of two in the run while the owner has not said whether they are.
 * Returns the desired list whole, and what to list.
 */
const besideOsm = (desired, others, answers, state, asRead) => {
  const listed = { waitingSamePlace: [], samePlaceTwice: [], answersUnused: [] };
  const idIn = (want, source = want.source ?? 'osm') => state.provenance.get(`${source}:${want.sourceId}`)?.place_id;
  const elementOf = new Map([...state.provenance.values()].filter(({ source }) => source === 'osm').map((row) => [row.place_id, row.source_id]));
  const sites = new Map(desired.map((want, i) => [want.sourceId, i]).filter(([, i]) => desired[i].table === 'dive_sites'));
  const out = [...desired];
  const keep = [];
  const pinOf = (other, sourceId) => {
    const answer = answers.samePlace.get(`${other.id} osm:${sourceId}`);
    return answer?.answer === 'yes' ? answer.pin : null;
  };
  const join = (other, sourceId, pin) => {
    const want = out[sites.get(sourceId)];
    const result = betterResult(want.result, other.result);
    const aside = result === want.result ? other.result : want.result;
    out[sites.get(sourceId)] = {
      ...want,
      ...(result === want.result ? {} : asRead(other.result, want, idIn(want) ?? idIn(other))),
      id: other.id,
      beneath: { source: other.source, sourceId: other.sourceId, values: other.osm },
      owner: pin === 'ours' ? { location: other.osm.location } : null,
      ...(aside?.notice === 'prohibited' && result.notice !== 'prohibited' ? { aside: 'the other result says diving is prohibited' } : {}),
    };
  };

  const open = [];
  const spokenFor = new Set();
  for (const other of others) {
    const id = idIn(other);
    const element = id === undefined ? undefined : elementOf.get(id);
    if (id !== undefined && isOver(state.places.get(id))) keep.push(other);
    else if (element === undefined) open.push(other);
    else {
      // One place since an earlier run, whatever the two are called now. Without its element it is left as
      // it is, like any place OpenStreetMap lost: the plan lists it.
      spokenFor.add(`osm:${element}`);
      if (sites.has(element)) join(other, element, pinOf(other, element));
    }
  }

  const namesOf = (want) => [want.osm.name, want.ownName, ...want.osm.alt_names, want.research?.name, ...(want.research?.alt_names ?? [])];
  const asPlace = (key, want) => ({ key, names: [...new Set(namesOf(want).filter((name) => typeof name === 'string'))], location: want.osm.location });
  const candidates = [...sites.keys()].filter((sourceId) => !isOver(state.places.get(state.provenance.get(`osm:${sourceId}`)?.place_id)));
  const found = matchPlaces(
    open.map((other) => asPlace(`site:${other.id}`, other)),
    candidates.map((sourceId) => asPlace(`osm:${sourceId}`, out[sites.get(sourceId)])),
    answers,
    spokenFor,
  );

  const byKey = new Map(open.map((other) => [`site:${other.id}`, other]));
  const waiting = new Set();
  for (const ask of found.asks) {
    const other = byKey.get(`site:${ask.id}`);
    const sourceId = ask.key.slice('osm:'.length);
    listed.waitingSamePlace.push({ id: ask.id, sourceId: other.sourceId, newSourceId: sourceId, why: `${ask.because}, ${Math.round(ask.metres)} m` });
    // The one the catalogue does not hold yet waits; when it holds neither, ours does.
    if (idIn(other) === undefined) waiting.add(other);
    else if (idIn(out[sites.get(sourceId)]) === undefined) waiting.add(sourceId);
  }
  for (const [key, { key: osmKey, pin }] of found.joined) {
    const other = byKey.get(key);
    const sourceId = osmKey.slice('osm:'.length);
    const [ours, theirs] = [idIn(other), state.provenance.get(`osm:${sourceId}`)?.place_id];
    byKey.delete(key);
    // Two places of the catalogue are the admin's to merge, never a run's.
    if (ours !== undefined && theirs !== undefined) listed.samePlaceTwice.push({ id: ours, sourceId: other.sourceId, newSourceId: sourceId });
    else join(other, sourceId, pin);
  }

  const ourIds = new Set(others.map(({ id }) => id));
  for (const { id, key, answer } of answers.samePlace.values()) {
    const sourceId = key.slice('osm:'.length);
    if (!ourIds.has(id) || !sites.has(sourceId)) listed.answersUnused.push({ id, sourceId, why: `same_place: ${answer}` });
  }
  return {
    desired: [...out.filter((want) => !waiting.has(want.sourceId)), ...keep, ...[...byKey.values()].filter((other) => !waiting.has(other))],
    listed,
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
export const withState = (built, results, regions, state, answers = noAnswers()) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const researched = new Map([...state.provenance.values()].filter(({ source }) => source === 'research').map((row) => [row.place_id, row]));
  /** `result` and its values as research of the OSM place `want`, whose id is `id`: the name in it is not OSM's. */
  const asRead = (result, want, id) => {
    const res = restated(result, researched.get(id)?.last_values.name);
    return { result: res, research: researchValues(res, regionIds, want.osm, want.ownName).values };
  };
  const given = (sourceId) => state.provenance.get(`research:${sourceId}`)?.last_values.name;
  const withNames = built.desired.map((want) => {
    const row = state.provenance.get(`osm:${want.sourceId}`);
    if (want.result === null || row === undefined) return want;
    const read = asRead(want.result, want, row.place_id);
    return read.result === want.result ? want : { ...want, ...read };
  });
  const beside = besideOsm(withNames, built.others, answers, state, asRead);
  const { desired } = beside;
  const listed = new Set(built.others.map(({ id }) => id));
  const planned = new Set(built.desired.filter((want) => want.table === 'dive_sites').map((want) => want.sourceId));
  const gone = [];
  const own = [];
  for (const res of results) {
    const id = ownIdOf(res);
    if (id !== null) {
      if (listed.has(id)) continue;
      const place = state.places.get(id)?.values;
      const values = foundValues(res, regionIds, place?.name ?? null);
      if (place?.location) {
        // A phone with no signal, and the browser, add a place with no country (geocode.ts).
        const country = isCountryCode(place.country) ? place.country : countryAt(place.location.latitude, place.location.longitude);
        values.region_id ??= regionAt(regions, place.location, country);
      }
      own.push({ id, research: values, result: res });
      continue;
    }
    const sourceId = osmIdOf(res);
    const before = state.provenance.get(`osm:${sourceId}`);
    if (planned.has(sourceId) || before?.place_table !== 'dive_sites' || !state.marks.has(before.place_id)) continue;
    const last = before.last_values;
    const osm = { ...last, region_id: last.location ? regionAt(regions, last.location, last.country) : null };
    const seen = restated(res, given(sourceId));
    const research = researchValues(seen, regionIds, osm, ownNameIn(last)).values;
    gone.push({ table: 'dive_sites', sourceId, kind: 'site', osm, research, result: seen, gone: true });
  }
  const placed = new Set(gone.map((want) => want.sourceId));
  return {
    desired: [...desired, ...gone],
    own,
    researchWithoutSite: built.researchWithoutSite.filter((sourceId) => !placed.has(sourceId)),
    notes: { listed: beside.listed, onTheList: new Set(built.others.map(({ source, sourceId }) => `${source}:${sourceId}`)) },
  };
};

/** What a run does, from what `buildDesired` made of the sources and what the catalogue holds. */
export const planBuilt = (built, { results, regions, answers }, state, newId) => {
  const { desired, own, researchWithoutSite, notes } = withState(built, results, regions, state, answers);
  const lookUp = {
    countryAt: ({ latitude, longitude }) => countryAt(latitude, longitude),
    regionAt: (location, country) => regionAt(regions, location, country),
  };
  return { plan: planImport(desired, state, newId, lookUp, own, notes), built: { ...built, researchWithoutSite } };
};

/** `planBuilt` from the sources themselves. */
export const decide = ({ elements, results, regions, others, answers }, state, newId) =>
  planBuilt(buildDesired(elements, results, regions, others), { results, regions, answers }, state, newId);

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
  try {
    const repo = researchRepo({ argv, env, cwd: process.cwd() });
    // Read as "no research", a wrong folder would insert places research rejected and retire every region.
    if (!existsSync(repo)) throw new Error(`The research repo is not there (${repo}): name it with --repo or PONOR_RESEARCH_DIR`);
    const paths = repoPaths(repo);
    results = readResults(paths.sites);
    regions = readRegions(paths.regions);
    others = readOthers(paths.others);
    answers = readAnswers(paths.answers);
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
    const { plan, built } = planBuilt(sources, { results, regions, answers }, state, uuidv7);
    const regionPlan = planRegions(regions, state.regions, regionRefsAfter(plan, state));
    console.log(
      formatSummary({ plan, regionPlan, built, researchFiles: results.length, osmAsOf: data.osm3s?.timestamp_osm_base ?? null, write }),
    );
    if (write) {
      const written = await applyImport(client, plan, regionPlan);
      const total = written.inserted + written.updated + written.provenance + written.layers + written.suggestions + written.regions;
      console.log(
        total === 0
          ? 'Nothing to write: the catalogue already says what the sources say.'
          : `Written in ${(written.ms / 1000).toFixed(1)} s: ${written.inserted} new places, ${written.updated} updated, ${written.provenance} provenance rows, research layers for ${written.layers} sites, ${written.marks} marks answered, ${written.regions} regions; ${written.suggestions} suggestions filed.`,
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
