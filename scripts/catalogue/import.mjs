#!/usr/bin/env node
// The catalogue import (#76 step 3): OpenStreetMap's dive sites and centres, the research results in
// `ponor-research`, and its region list, into the project's catalogue — through `catalogue_provenance`,
// so a place keeps its id across every run. scripts/catalogue/README.md says how to run it and what
// it decides; DESIGN.md §5 says why.
//
//   node --env-file=<file> scripts/catalogue/import.mjs [--input overpass.json] [--repo DIR] [--write]
//
// Without --write it prints what it would do and writes nothing.
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import pg from 'pg';
import { uuidv7 } from 'uuidv7';

import { classifyOsmTags, displayName } from '../osm/classify.mjs';
import { loadOverpass, position, runtimeError } from '../osm/overpass.mjs';
import { repoPaths, researchRepo } from '../research/paths.mjs';
import { countryAt } from './country.mjs';
import { applyImport, connectionConfig, readState } from './db.mjs';
import { isCountryCode } from './fields.mjs';
import { planImport } from './plan.mjs';
import { planRegions, readRegions, regionAt, regionRefsAfter } from './regions.mjs';
import { readResults } from './research.mjs';
import { describeError, formatSummary } from './summary.mjs';
import { foundValues, osmValues, ownNameIn, researchValues, restated } from './values.mjs';

/** Why an Overpass answer must not be imported, or null. A partial answer would look like vanished places. */
export const checkOverpass = (data) => {
  const stopped = runtimeError(data);
  if (stopped) return `Overpass stopped the query: ${stopped}`;
  if (!Array.isArray(data?.elements) || data.elements.length === 0) return 'Overpass returned no elements';
  return null;
};

/** The site a result is of: OpenStreetMap's (`node/1`), or a place a diver added, by our own id (#148). */
const osmIdOf = (result) => (result.key.startsWith('osm:') ? result.key.slice('osm:'.length) : null);
const ownIdOf = (result) => (result.key.startsWith('site:') ? result.key.slice('site:'.length) : null);

/**
 * Every named, positioned OSM dive place with what each source says about it (plan.mjs' input).
 * Research covers sites: a result whose element is not a site (gone, or retagged as a centre) is listed.
 * A site's region is the one its position lies in; research may name another (`overlay`).
 * `ownIds` are the places divers added that have a result, for `readState` to read as well.
 */
export const buildDesired = (elements, results, regions) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const bySourceId = new Map(results.filter((res) => osmIdOf(res) !== null).map((res) => [osmIdOf(res), res]));
  const desired = [];
  const skipped = { unnamed: 0, noPosition: 0 };
  const used = new Set();
  for (const element of elements) {
    const tags = element.tags ?? {};
    const kind = classifyOsmTags(tags);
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
  return {
    desired,
    skipped,
    researchWithoutSite: [...bySourceId.keys()].filter((sourceId) => !used.has(sourceId)),
    noCountry: desired.filter((want) => want.osm.country === null).length,
    ownIds: results.map(ownIdOf).filter((id) => id !== null),
  };
};

/**
 * What only the catalogue can tell of the results (#148), so asked for once it is read:
 *   own      the results of places divers added, with what research says of each
 *   desired  `built.desired`, and the marked sites OpenStreetMap no longer has as sites, planned from its
 *            last values: the admin asked for that research, so it goes in though the element is gone, or
 *            is a centre now (that one is in `built.desired` too, for the plan to list)
 * `researchWithoutSite` is then only what has nowhere to go.
 */
export const withState = (built, results, regions, state) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const given = (sourceId) => state.provenance.get(`research:${sourceId}`)?.last_values.name;
  const desired = built.desired.map((want) => {
    if (want.result === null || !state.provenance.has(`osm:${want.sourceId}`)) return want;
    const res = restated(want.result, given(want.sourceId));
    return res === want.result ? want : { ...want, result: res, research: researchValues(res, regionIds, want.osm, want.ownName).values };
  });
  const planned = new Set(desired.filter((want) => want.table === 'dive_sites').map((want) => want.sourceId));
  const gone = [];
  const own = [];
  for (const res of results) {
    const id = ownIdOf(res);
    if (id !== null) {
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
  };
};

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
  try {
    const repo = researchRepo({ argv, env, cwd: process.cwd() });
    // Read as "no research", a wrong folder would insert places research rejected and retire every region.
    if (!existsSync(repo)) throw new Error(`The research repo is not there (${repo}): name it with --repo or PONOR_RESEARCH_DIR`);
    const paths = repoPaths(repo);
    results = readResults(paths.sites);
    regions = readRegions(paths.regions);
  } catch (error) {
    console.error(`${error.message}. Nothing was written.`);
    return 1;
  }
  const built = buildDesired(data.elements, results, regions);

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
    const state = await readState(client, built.ownIds);
    const { desired, own, researchWithoutSite } = withState(built, results, regions, state);
    const lookUp = {
      countryAt: ({ latitude, longitude }) => countryAt(latitude, longitude),
      regionAt: (location, country) => regionAt(regions, location, country),
    };
    const plan = planImport(desired, state, uuidv7, lookUp, own);
    const regionPlan = planRegions(regions, state.regions, regionRefsAfter(plan, state));
    console.log(
      formatSummary({ plan, regionPlan, built: { ...built, researchWithoutSite }, researchFiles: results.length, osmAsOf: data.osm3s?.timestamp_osm_base ?? null, write }),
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
