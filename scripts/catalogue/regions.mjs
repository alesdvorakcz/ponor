// The curated region list (#91) — `ponor-research/regions.json`, the master copy until #56's admin
// area exists — and what loading it into `dive_regions` changes (#76 step 3).
//
// Every phone pulls `dive_regions` whole, so a region is upserted only when it changed, and one that
// left the file is retired with `deleted_at` (never deleted: a phone that pulled it would keep it for
// good) — and only once no place points at it. One that a place still points at is listed instead.
import { existsSync, readFileSync } from 'node:fs';

import { sameValue } from './fields.mjs';

/** The list in `file`, or none when there is no file yet. */
export const readRegions = (file) => {
  if (!existsSync(file)) return [];
  const list = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(list) || !list.every((region) => typeof region?.id === 'string' && region.id !== '')) {
    throw new Error('regions.json: expected a list of { id, name, countries }, each with an id');
  }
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
