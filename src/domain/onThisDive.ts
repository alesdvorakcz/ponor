import { salinityFor } from './siteDefaults';
import { wordsOf } from './words';
import {
  ENTRY_VALUES,
  SITE_TYPE_VALUES,
  WATER_BODY_VALUES,
  type DiveFeature,
  type DiveSite,
  type Entry,
  type WaterBody,
} from './types';

/**
 * **What the *On this dive* chips offer** (#63): the site's types, plus any the dive already
 * holds, in the vocabulary's order, then Night and Training, which belong to no site. `others`
 * is every site type left over, for the "more" fold. A token this build does not know
 * (`cavern`) is in neither list: it is kept on the dive and shown by its own reader, never
 * offered as a choice (§10's store-and-flag).
 */
export function offeredFeatures(
  siteTypes: readonly string[] | null,
  held: readonly string[],
): { offered: DiveFeature[]; others: DiveFeature[] } {
  const wanted = new Set<string>([...wordsOf(siteTypes), ...held]);
  const offered: DiveFeature[] = [];
  const others: DiveFeature[] = [];
  for (const type of SITE_TYPE_VALUES) (wanted.has(type) ? offered : others).push(type);
  offered.push('night', 'training');
  return { offered, others };
}

/**
 * **The site's ways in, when it has a choice of them** (#63): the known ones in `ENTRY_VALUES`'
 * order, for two or more; `null` for one, none, or no site — a single way is the dive's by
 * default (`siteDefaultValue`), so there is nothing to pick.
 */
export function siteWaysIn(site: Pick<DiveSite, 'entry'> | null): Entry[] | null {
  if (site === null) return null;
  const words = new Set(wordsOf(site.entry));
  const known = ENTRY_VALUES.filter((way) => words.has(way));
  return known.length >= 2 ? known : null;
}

/**
 * **Whether the Water and Entry rows fold into the site's line** (#63): the dive says exactly
 * what the site says, so there is nothing on them worth a row. Non-null only when the site has a
 * water body, the dive's is the same, its salinity is what that water implies (the site's own,
 * or the water body's), and its entry is the site's single way in, or — for a site with several
 * — any of them or none. `entry` is set only for a one-way site; a several-way site draws its
 * own row.
 */
export function waterFold(
  site: Pick<DiveSite, 'waterBody' | 'salinity' | 'entry'> | null,
  values: { waterBody: string | null; salinity: string | null; entry: string | null },
): { waterBody: WaterBody; entry: Entry | null } | null {
  if (site === null) return null;
  const water = (site.waterBody ?? '').trim();
  const body = WATER_BODY_VALUES.find((candidate) => candidate === water);
  if (body === undefined || values.waterBody?.trim() !== body) return null;
  const implied = salinityFor({
    waterBody: body,
    typed: undefined,
    site,
    inherited: {},
  }).value;
  if (values.salinity?.trim() !== implied) return null;
  const ways = wordsOf(site.entry);
  const entry = values.entry?.trim() || null;
  if (ways.length === 0) return entry === null ? { waterBody: body, entry: null } : null;
  if (ways.length === 1) {
    return entry === ways[0] ? { waterBody: body, entry: entry as Entry } : null;
  }
  return entry === null || ways.includes(entry) ? { waterBody: body, entry: null } : null;
}
