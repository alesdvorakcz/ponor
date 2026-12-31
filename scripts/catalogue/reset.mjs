#!/usr/bin/env node
// The catalogue reset (#76 step 3): every imported place back to what its sources said at the last
// import, with the same id, and the test state hung on imported places cleared — so the community
// tools (#54–#57) can be tested on real volume again and again. Only on a project marked as a test
// project (supabase/README.md); it asks the project, not a flag. scripts/catalogue/README.md says
// what it clears and what it never touches.
//
//   node --env-file=<file> scripts/catalogue/reset.mjs [--write]
//
// Without --write it prints what it would do and writes nothing. The import should run next: it
// reloads research's facts and notes, which the reset clears, and gives a place that had been moved the
// country and region of OSM's position again (its last values hold those of where it was moved to).
import { pathToFileURL } from 'node:url';

import pg from 'pg';

import { capValues } from './caps.mjs';
import { NOT_A_TEST_PROJECT, applyReset, connectionConfig, countResetRows, isTestProject, readState } from './db.mjs';
import { NOT_A_SOURCE, fieldsOf, sameValue } from './fields.mjs';
import { describeError } from './summary.mjs';
import { laid, withOwner } from './values.mjs';

/**
 * Which imported places differ from their sources' last values — a field, a merge, a tombstone or the review's state —
 * and what they go back to: OSM's last values with research's laid over them, as the import wrote
 * them, `status` included (hidden where research found no dive site), and on top what the owner decided.
 * Of a place two sources have, OSM's are the values it follows (#236). Only places a source names.
 */
export const planReset = (state) => {
  const restores = [];
  let unchanged = 0;
  const lead = new Map();
  const said = new Map();
  for (const row of state.provenance.values()) {
    if (NOT_A_SOURCE.includes(row.source)) said.set(`${row.source}:${row.place_id}`, row.last_values);
    else if (row.source === 'osm' || !lead.has(row.place_id)) lead.set(row.place_id, row);
  }
  for (const row of lead.values()) {
    const place = state.places.get(row.place_id);
    if (place === undefined || place.table !== row.place_table) continue;
    const table = row.place_table;
    const research = said.get(`${table === 'dive_centers' ? 'centre_research' : 'research'}:${row.place_id}`) ?? null;
    const target = capValues(table, withOwner(laid(table, row.last_values, research), said.get(`owner:${row.place_id}`)));
    const values = Object.fromEntries(fieldsOf(table).map((f) => [f, target[f] ?? null]));
    // A region retired since (it left regions.json once no site pointed at it) is not pointed at again.
    if (values.region_id) {
      const region = state.regions.get(values.region_id);
      if (region === undefined || (region.deleted_at !== null && region.deleted_at !== undefined)) values.region_id = null;
    }
    const differs =
      fieldsOf(table).some((f) => !sameValue(values[f], place.values[f])) ||
      (place.merged_into !== null && place.merged_into !== undefined) ||
      (place.deleted_at !== null && place.deleted_at !== undefined) ||
      place.unreviewed === true;
    if (differs) restores.push({ table, id: row.place_id, values, readAt: place.readAt });
    else unchanged += 1;
  }
  return { restores, unchanged };
};

async function main(argv, env) {
  const write = argv.includes('--write');
  let config;
  try {
    config = connectionConfig(env);
  } catch (error) {
    console.error(`${error.message}. Nothing was changed.`);
    return 1;
  }
  const client = new pg.Client(config);
  try {
    await client.connect();
  } catch (error) {
    console.error(`${describeError(error, { connected: false })} Nothing was changed.`);
    return 1;
  }
  try {
    if (!(await isTestProject(client))) {
      console.error(NOT_A_TEST_PROJECT);
      return 1;
    }
    const plan = planReset(await readState(client));
    const rows = await countResetRows(client);
    console.log(`${plan.restores.length} imported places to put back, ${plan.unchanged} already as their sources say`);
    console.log(`Review-queue rows on imported sites to clear: ${rows.queueRows}`);
    console.log(`Divers' versions of imported places to clear: ${rows.versionRows}`);
    console.log(`Research facts and review notes on imported sites to clear: ${rows.researchRows}`);
    console.log(`Links of dive centres to their sites to clear: ${rows.linkRows}`);
    if (!write) {
      console.log('Dry run — nothing changed. Run again with --write to apply.');
      return 0;
    }
    const done = await applyReset(client, plan);
    console.log(
      `Written in ${(done.ms / 1000).toFixed(1)} s: put back ${done.restored} places; cleared ${done.queueRows} queue rows, ${done.versionRows} versions, ${done.researchRows} research rows and ${done.linkRows} links of dive centres.`,
    );
    console.log("Run the import next: it reloads research's facts and notes, and the country and region of places that had been moved.");
    return 0;
  } catch (error) {
    console.error(
      error?.message === NOT_A_TEST_PROJECT
        ? NOT_A_TEST_PROJECT
        : `${describeError(error, { connected: true })}${error?.outcomeUnknown ? '' : ' Nothing was changed.'}`,
    );
    return 1;
  } finally {
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
