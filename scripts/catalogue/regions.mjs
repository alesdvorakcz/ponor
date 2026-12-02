// The curated region list (#91) — `ponor-research/regions.json`, the master copy until #56's admin
// area exists — and what loading it into `dive_regions` changes (#76 step 3).
//
// Every phone pulls `dive_regions` whole, so a region is upserted only when it changed, and one that
// left the file is retired with `deleted_at` (never deleted: a phone that pulled it would keep it for
// good) — and only once no place points at it. One that a place still points at is listed instead.
import { existsSync, readFileSync } from 'node:fs';

import { sameValue } from './fields.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The list in `file`. A research repo always holds one (`[]` when nothing is curated yet), so a missing
 * file means the wrong folder — and reading it as "no regions" would retire every region. Each id must
 * be a lower-case UUID, the spelling Postgres hands back: an upper-case one (macOS `uuidgen` prints
 * those) would never match what is stored, and every run would write the regions again.
 */
export const readRegions = (file) => {
  if (!existsSync(file)) throw new Error(`regions.json: not found in the research repo (${file})`);
  const list = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(list) || !list.every((region) => typeof region?.id === 'string' && region.id !== '')) {
    throw new Error('regions.json: expected a list of { id, name, countries }, each with an id');
  }
  const bad = list.find((region) => !UUID.test(region.id));
  if (bad !== undefined) throw new Error(`regions.json: the id ${bad.id} is not a lower-case UUID`);
  return list.map(({ id, name, countries }) => ({ id, name: name ?? null, countries: countries ?? [] }));
};

/**
 * @param {{ id: string, name: string | null, countries: string[] }[]} fileRegions
 * @param {Map<string, { name: string | null, countries: string[], deleted_at: unknown }>} stored
 * @param {Set<string>} referenced the region ids some place points at
 */
export const planRegions = (fileRegions, stored, referenced) => {
  const inFile = new Set(fileRegions.map((region) => region.id));
  const upserts = fileRegions.filter((region) => {
    const held = stored.get(region.id);
    return (
      held === undefined ||
      !sameValue(held.name, region.name) ||
      !sameValue(held.countries, region.countries) ||
      (held.deleted_at !== null && held.deleted_at !== undefined)
    );
  });
  const gone = [...stored].filter(([id, held]) => !inFile.has(id) && (held.deleted_at === null || held.deleted_at === undefined));
  return {
    upserts,
    retire: gone.filter(([id]) => !referenced.has(id)).map(([id]) => id),
    stillReferenced: gone.filter(([id]) => referenced.has(id)).map(([id]) => id),
  };
};

/**
 * The regions sites will point at once `plan` is written: the imported sites' region after the plan, and
 * whatever region a place with no provenance holds (the admin may have set one). Read before the plan,
 * the refs would keep a region the same run takes off its last site, and retire it only a run later.
 */
export const regionRefsAfter = (plan, state) => {
  const refs = new Set(state.foreignRegionRefs ?? []);
  const updated = new Map(plan.updates.filter((row) => row.table === 'dive_sites').map((row) => [row.id, row.values]));
  for (const [id, place] of state.places) {
    if (place.table !== 'dive_sites') continue;
    const regionId = (updated.get(id) ?? place.values).region_id;
    if (regionId !== null && regionId !== undefined) refs.add(regionId);
  }
  for (const row of plan.inserts) {
    if (row.table === 'dive_sites' && row.values.region_id) refs.add(row.values.region_id);
  }
  return refs;
};
