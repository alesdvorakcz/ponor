import { foldForMatching } from './search';
import type { DiveRegion, DiveSite } from './types';

/**
 * **The Sites directory's *Region* filter, as rules** (#93, strip 8's pick A). Regions are a curated
 * list the research import and the admin write (#91, `db/regions.ts`); a place points at one by
 * `regionId`. Pure: the Regions page and the directory render what these say.
 *
 * Counted over the phone's own pickable places (`useDiveSites`), since the whole catalogue is on every
 * phone (§5) — so a count is what the directory will list when that region is chosen, never a figure
 * from somewhere else. Region names are English as stored, in both languages (§10).
 */

/** One region the Regions page offers: its id, its name as stored (trimmed), and how many places. */
export interface RegionChoice {
  id: string;
  name: string;
  count: number;
}

/** A region's name as text worth showing — trimmed, or null for none. */
function nameOf(region: DiveRegion | null | undefined): string | null {
  const name = region?.name;
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * **How many places each region holds**, by region id. A place in no region counts nowhere — the
 * *All* row counts it — and a row it cannot read (another build's, a stray value) costs that row,
 * never the page, as every list rule in `domain/` does.
 */
export function regionCounts(sites: readonly Pick<DiveSite, 'regionId'>[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const site of sites) {
    const id: unknown = site?.regionId;
    if (typeof id !== 'string' || id === '') continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * **The regions the Regions page lists**: every named region holding at least one place, by its
 * folded name (then id, so two spelled alike cannot swap between renders) — `browseCatalogue`'s
 * order, so *Éire* sits among the E's. A region with nothing in it is not offered: choosing it would
 * open an empty directory. A count for a region the list does not hold (retired, or not pulled yet)
 * is not offered either, since there is no name to show it under.
 */
export function regionChoices(regions: readonly DiveRegion[], counts: ReadonlyMap<string, number>): RegionChoice[] {
  const choices: (RegionChoice & { folded: string })[] = [];
  for (const region of regions) {
    const name = nameOf(region);
    if (name === null) continue;
    const count = counts.get(region.id) ?? 0;
    if (count <= 0) continue;
    choices.push({ id: region.id, name, count, folded: foldForMatching(name) });
  }
  return choices
    .sort((a, b) => (a.folded !== b.folded ? (a.folded < b.folded ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ id, name, count }) => ({ id, name, count }));
}

/**
 * **Each region's name by its id**, as it is shown — the directory's pill names its filter with it.
 * Only named regions: an id with no name here is a region the phone cannot name, which the directory
 * reads as no filter at all.
 */
export function regionNames(regions: readonly DiveRegion[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const region of regions) {
    const name = nameOf(region);
    if (name !== null) names.set(region.id, name);
  }
  return names;
}

/**
 * **Each region's name by its id, folded** (`foldForMatching`), for search — `browseCatalogue`'s
 * `foldedRegionOf` in the directory and the picker. Folded here, once per region, and memoised by the
 * caller on the region list, so a keystroke over thousands of places folds no region name (#36's
 * rule: fold once, compare many). Only named regions — a blank name finds nothing.
 */
export function foldedRegionNames(regions: readonly DiveRegion[]): ReadonlyMap<string, string> {
  const folded = new Map<string, string>();
  for (const [id, name] of regionNames(regions)) folded.set(id, foldForMatching(name));
  return folded;
}
