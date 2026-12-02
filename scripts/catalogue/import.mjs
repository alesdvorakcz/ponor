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
import { applyImport, connectionConfig, readState } from './db.mjs';
import { planImport } from './plan.mjs';
import { planRegions, readRegions, regionAt, regionRefsAfter } from './regions.mjs';
import { readResults } from './research.mjs';
import { describeError, formatSummary } from './summary.mjs';
import { osmValues, researchValues } from './values.mjs';

/** Why an Overpass answer must not be imported, or null. A partial answer would look like vanished places. */
export const checkOverpass = (data) => {
  const stopped = runtimeError(data);
  if (stopped) return `Overpass stopped the query: ${stopped}`;
  if (!Array.isArray(data?.elements) || data.elements.length === 0) return 'Overpass returned no elements';
  return null;
};

/**
 * Every named, positioned OSM dive place with what each source says about it (plan.mjs' input).
 * Research covers sites: a result whose element is not a site (gone, or retagged as a centre) is listed.
 * A site's region is the one its position lies in, unless research names another; those are listed.
 */
export const buildDesired = (elements, results, regions) => {
  const regionIds = new Set(regions.map((region) => region.id));
  const bySourceId = new Map(results.map((res) => [res.key.replace(/^osm:/, ''), res]));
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
    const { table, sourceId, values } = osmValues(element, kind);
    const res = table === 'dive_sites' ? bySourceId.get(sourceId) : undefined;
    if (res !== undefined) used.add(sourceId);
    if (table === 'dive_sites') values.region_id = regionAt(regions, values.location, values.country);
    desired.push({
      table,
      sourceId,
      kind,
      osm: values,
      research: res === undefined ? null : researchValues(res, regionIds).values,
      result: res ?? null,
    });
  }
  const sites = desired.filter((want) => want.table === 'dive_sites');
  const byResearch = (want) => want.research?.region_id ?? null;
  return {
    desired,
    skipped,
    noRegion: sites.filter((want) => want.osm.region_id === null && byResearch(want) === null).length,
    regionByResearch: sites
      .filter((want) => byResearch(want) !== null && byResearch(want) !== want.osm.region_id)
      .map((want) => want.sourceId),
    researchWithoutSite: [...bySourceId.keys()].filter((sourceId) => !used.has(sourceId)),
    noCountry: desired.filter((want) => want.osm.country === null).length,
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
    const state = await readState(client);
    const plan = planImport(built.desired, state, uuidv7);
    const regionPlan = planRegions(regions, state.regions, regionRefsAfter(plan, state));
    console.log(
      formatSummary({ plan, regionPlan, built, researchFiles: results.length, osmAsOf: data.osm3s?.timestamp_osm_base ?? null, write }),
    );
    if (write) {
      const written = await applyImport(client, plan, regionPlan);
      const total = written.inserted + written.updated + written.provenance + written.layers + written.regions;
      console.log(
        total === 0
          ? 'Nothing to write: the catalogue already says what the sources say.'
          : `Written in ${(written.ms / 1000).toFixed(1)} s: ${written.inserted} new places, ${written.updated} updated, ${written.provenance} provenance rows, research layers for ${written.layers} sites, ${written.regions} regions.`,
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
