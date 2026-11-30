import { isOcean, salinityFor } from './siteDefaults';
import { wordsOf } from './words';
import {
  ENTRY_VALUES,
  SALINITY_VALUES,
  SITE_TYPE_VALUES,
  WATER_BODY_VALUES,
  type DiveFeature,
  type DiveSite,
  type Entry,
  type Salinity,
  type WaterBody,
} from './types';

/**
 * **What the *On this dive* chips offer** (#63): the site's types, plus any the dive already
 * holds, in the vocabulary's order, then Night and Training, which belong to no site. `others`
 * is every site type left over, for the "more" fold. A token this build does not know
 * (`cavern`) is in neither list: it is kept on the dive and shown by its own reader, never
 * offered as a choice (§10's store-and-flag). A held member is the word it holds (`wordsOf`, as
 * for a place's sets): a synced `wreck ` is the wreck.
 */
export function offeredFeatures(
  siteTypes: readonly string[] | null,
  held: readonly string[],
): { offered: DiveFeature[]; others: DiveFeature[] } {
  const wanted = new Set<string>([...wordsOf(siteTypes), ...wordsOf(held)]);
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
  const known = knownWays(site);
  return known.length >= 2 ? known : null;
}

/** The site's known, distinct ways in, in `ENTRY_VALUES`' order — the one count `siteWaysIn` and
 * `waterFold` share, so a site folds as several-way exactly when it is asked as several-way. */
function knownWays(site: Pick<DiveSite, 'entry'>): Entry[] {
  const words = new Set(wordsOf(site.entry));
  return ENTRY_VALUES.filter((way) => words.has(way));
}

/**
 * **Whether the Water and Entry rows fold into the site's line** (#63): the dive says exactly
 * what the site says, so there is nothing on them worth a row. Non-null only when the site has a
 * water body, the dive's is the same, its salinity is what that water implies (the site's own,
 * or the water body's), and its entry is the site's single way in, or — for a site with several
 * — any of them or none. `entry` is set only for a one-way site; a several-way site draws its
 * own row.
 *
 * **The ocean's salinity is not compared**: its row is hidden and a new dive is saved salt
 * whatever the form holds (`oceanIsSalt`), so a salinity left over from other water must not keep
 * the rows out. `salinity` is set only when the site's differs from what its water body says on
 * its own — a salt lake — so the line names it (*Lake · Salt · Shore*); the ocean never does.
 */
export function waterFold(
  site: Pick<DiveSite, 'waterBody' | 'salinity' | 'entry'> | null,
  values: { waterBody: string | null; salinity: string | null; entry: string | null },
): { waterBody: WaterBody; salinity: Salinity | null; entry: Entry | null } | null {
  if (site === null) return null;
  const water = (site.waterBody ?? '').trim();
  const body = WATER_BODY_VALUES.find((candidate) => candidate === water);
  if (body === undefined || values.waterBody?.trim() !== body) return null;
  const implied = salinityFor({ waterBody: body, typed: undefined, site, inherited: {} }).value;
  if (!isOcean(body) && values.salinity?.trim() !== implied) return null;
  const own = salinityFor({ waterBody: body, typed: undefined, site: null, inherited: {} }).value;
  const salinity = implied !== own ? (SALINITY_VALUES.find((known) => known === implied) ?? null) : null;
  const ways = knownWays(site);
  const entry = values.entry?.trim() || null;
  const fold = (way: Entry | null) => ({ waterBody: body, salinity, entry: way });
  if (ways.length === 0) return entry === null ? fold(null) : null;
  const [only] = ways;
  if (ways.length === 1) return entry === only ? fold(only) : null;
  return entry === null || ways.some((way) => way === entry) ? fold(null) : null;
}

/**
 * **From where a site's altitude is worth saying** (#63): at 300 m and above a dive is an
 * altitude dive, with its own tables and ascent rules, so the dive detail shows the site's
 * altitude from here and says nothing below it.
 */
export const ALTITUDE_DIVING_FROM_M = 300;
