/**
 * **The site page's rules** (#93, spec 2026-12-04-site-page-design): which research fields stand behind
 * which row, which source numbers a line may show, what a disputed row's figures are, which mark cards
 * and credit lines a place earns. Pure — the screen formats the figures and words them (i18n).
 */
import type { OwnField } from './ownVersion';
import type { SiteDetails } from './siteDetails';
import { SITE_NOTICE_VALUES, type DiveRegion, type DiveSite, type SiteNotice } from './types';

export type SiteRow =
  | 'visibility'
  | 'current'
  | 'water'
  | 'bestMonths'
  | 'siteTypes'
  | 'waterBody'
  | 'entry'
  | 'suitableFor'
  | 'siteDepth'
  | 'wreck'
  | 'altNames';

/** Row → the research fields (keys of `field_sources` and of a variant) it rests on. */
export const ROW_FIELDS: Record<SiteRow, readonly string[]> = {
  visibility: ['visibility_min_m', 'visibility_max_m'],
  current: ['current'],
  water: ['water_temp_min_c', 'water_temp_max_c'],
  bestMonths: ['best_months'],
  siteTypes: ['site_types'],
  waterBody: ['water_body'],
  entry: ['entry'],
  suitableFor: ['suitable_for', 'difficulty_wording'],
  siteDepth: ['min_depth_m', 'max_depth_m'],
  wreck: ['wreck_sunk_year'],
  altNames: ['alt_name'],
};

/**
 * **Where a field of the diver's own version stands among research's marks** (#55, strip 3b's pick A):
 * the row of *The site* it is drawn in, or the description. Research describes the public value, so a
 * field that is the diver's carries none of its marks — no raised numbers after the description, no
 * *sources give …*, no sources' wording under *Suitable for* — and its sources leave the section's
 * *Sources* line; they come back when the field is public again. A field research says nothing about
 * (the name, the country, the position, altitude, salinity, a wreck's name — *Wreck* rests on the year
 * alone, `ROW_FIELDS.wreck`) is not here, so a diver's own wreck name leaves the public year's marks be.
 */
export const OWN_FIELD_ROWS: Record<string, SiteRow | 'description'> = {
  site_types: 'siteTypes',
  water_body: 'waterBody',
  entry: 'entry',
  suitable_for: 'suitableFor',
  max_depth_m: 'siteDepth',
  wreck_sunk_year: 'wreck',
  alt_names: 'altNames',
  description: 'description',
};

/** The rows (and the description) that hold a field of the diver's own, and so carry no research mark. */
export function ownRows(own: ReadonlySet<OwnField>): ReadonlySet<SiteRow | 'description'> {
  const rows = new Set<SiteRow | 'description'>();
  for (const field of own) {
    const row = Object.prototype.hasOwnProperty.call(OWN_FIELD_ROWS, field) ? OWN_FIELD_ROWS[field] : undefined;
    if (row !== undefined) rows.add(row);
  }
  return rows;
}

/** `rows` without those holding a field of the diver's own — what a section's *Sources* line may count. */
export function withoutOwnRows(rows: readonly SiteRow[], own: ReadonlySet<OwnField>): SiteRow[] {
  const mine = ownRows(own);
  return rows.filter((row) => !mine.has(row));
}

const sortedUnique = (numbers: readonly number[], listed: ReadonlySet<number>): number[] =>
  [...new Set(numbers.filter((n) => listed.has(n)))].sort((a, b) => a - b);

/** A section's *Sources* line: the sorted union over the rows it shows, only numbers the list has. */
export function sectionSources(
  fieldSources: Readonly<Record<string, number[]>> | null | undefined,
  rows: readonly SiteRow[],
  listed: ReadonlySet<number>,
): number[] {
  const all: number[] = [];
  for (const row of rows) {
    for (const field of ROW_FIELDS[row]) {
      const numbers = fieldSources?.[field];
      if (Array.isArray(numbers)) all.push(...numbers);
    }
  }
  return sortedUnique(all, listed);
}

/** A text's raised numbers: sorted, unique, never one pointing at a source the list lacks. */
export const knownSources = (numbers: readonly number[], listed: ReadonlySet<number>): number[] =>
  sortedUnique(numbers, listed);

export type VariantFigures =
  | { kind: 'spread'; low: number; high: number }
  | { kind: 'ends'; shallow: [number, number] | number; deep: [number, number] | number }
  | { kind: 'list'; values: (number | string)[] };

/** The rows a variants line can stand under. */
export type VariantRow = 'visibility' | 'water' | 'siteDepth' | 'current' | 'wreck' | 'waterBody';

const numbersOf = (details: SiteDetails, field: string): number[] =>
  (details.variants.find((variant) => variant.field === field)?.values ?? []).flatMap((entry) =>
    typeof entry.value === 'number' ? [entry.value] : [],
  );

const span = (figures: readonly number[]): [number, number] => [Math.min(...figures), Math.max(...figures)];

/**
 * What a disputed row's variants line says, or null when none of the row's fields is disputed.
 * `shown` is the row's own min/max as the page draws it (it joins the spread).
 */
export function variantsFor(
  row: VariantRow,
  details: SiteDetails,
  shown: { min: number | null; max: number | null } | null,
): VariantFigures | null {
  if (row === 'visibility' || row === 'water') {
    const fields = ROW_FIELDS[row];
    const disputed = fields.flatMap((field) => numbersOf(details, field));
    if (disputed.length === 0) return null;
    const figures = [...disputed, ...(shown ? [shown.min, shown.max] : [])].filter((n): n is number => n !== null);
    const [low, high] = span(figures);
    return { kind: 'spread', low, high };
  }
  if (row === 'siteDepth') {
    const shallow = numbersOf(details, 'min_depth_m');
    const deep = numbersOf(details, 'max_depth_m');
    if (shallow.length === 0 && deep.length === 0) return null;
    const shallowEnd = shallow.length > 0 ? span(shallow) : (shown?.min ?? null);
    const deepEnd = deep.length > 0 ? span(deep) : (shown?.max ?? null);
    if (shallowEnd !== null && deepEnd !== null) return { kind: 'ends', shallow: shallowEnd, deep: deepEnd };
    // An end with no figure at all cannot be drawn as an end: fall back to one spread of what is known.
    const known = [...shallow, ...deep, shown?.min, shown?.max].filter((n): n is number => typeof n === 'number');
    const [low, high] = span(known);
    return { kind: 'spread', low, high };
  }
  const field = row === 'current' ? 'current' : row === 'wreck' ? 'wreck_sunk_year' : 'water_body';
  const values = details.variants.find((variant) => variant.field === field)?.values.map((entry) => entry.value) ?? [];
  return values.length === 0 ? null : { kind: 'list', values };
}

/**
 * The region line's parts; the country stays a code (the screen names it), the region needs a known id
 * and a name that is not blank — `regions.ts`' rule, so the line never opens a filter the directory
 * does not offer.
 */
export function regionLineParts(
  site: Pick<DiveSite, 'country' | 'regionId'>,
  regionsById: ReadonlyMap<string, Pick<DiveRegion, 'id' | 'name'>>,
): { country: string | null; region: { id: string; name: string } | null } {
  const found = site.regionId === null ? undefined : regionsById.get(site.regionId);
  const name = typeof found?.name === 'string' ? found.name.trim() : '';
  return {
    country: site.country,
    region: found !== undefined && name !== '' ? { id: found.id, name } : null,
  };
}

/**
 * The mark cards, the notice first, then unclear. A notice is a word stored and never checked (§6),
 * so one this build does not know draws no card — it has no name or glyph here, and a raw key on
 * a card would be worse than no card.
 */
export function markCards(site: Pick<DiveSite, 'notice' | 'research'>): ('prohibited' | 'sensitive' | 'unclear')[] {
  const notice = (SITE_NOTICE_VALUES as readonly string[]).includes(site.notice ?? '') ? (site.notice as SiteNotice) : null;
  return [...(notice === null ? [] : [notice]), ...(site.research === 'unclear' ? (['unclear'] as const) : [])];
}

/** The one word a place's row says about it outside its page (#93, strip 5). */
export type ListMark = 'unclear' | 'prohibited';

/**
 * **What a list row says about a place's marks** (#93, strip 5): *diving prohibited* or
 * *unconfirmed*, one word in the row's meta line — in the picker, the Sites directory and the Map's
 * sheet of a dived place. **A ban outranks unconfirmed** when both hold: a row has room for one word,
 * and a ban is the stronger fact (the page shows both cards). A grave says nothing outside its page,
 * and a notice word this build does not know says nothing either (`markCards`' rule). The columns are
 * optional because a centre has neither: it is never marked.
 */
export function listMark(place: Partial<Pick<DiveSite, 'notice' | 'research'>>): ListMark | null {
  if (place.notice === 'prohibited') return 'prohibited';
  if (place.research === 'unclear') return 'unclear';
  return null;
}

/**
 * The words of a place's `source` that somebody is credited for (#93, #236). `page` is not one: a position
 * quoted from a web page has that page among its sources. A word this build does not know gives no line, so a
 * new source needs a build that knows it before its places are loaded.
 */
const CREDITED_SOURCES = ['osm', 'submersion', 'wikidata', 'fknms'] as const;
export type CreditedSource = (typeof CREDITED_SOURCES)[number];

export type CreditLine =
  | { kind: 'researched'; at: string; count: number }
  | { kind: 'centreSites' }
  | { kind: CreditedSource }
  | { kind: 'saved'; at: string };

export function creditLines(input: {
  details: SiteDetails | null;
  source: string | null;
  offlineCopyAt: string | null;
  /** Whether the page lists the sites a centre goes to (#196), which are not its place's source's. */
  listsSites?: boolean;
}): CreditLine[] {
  const lines: CreditLine[] = [];
  if (input.details?.researchedAt) {
    lines.push({ kind: 'researched', at: input.details.researchedAt, count: input.details.sources.length });
  }
  if (input.listsSites === true) lines.push({ kind: 'centreSites' });
  const credited = CREDITED_SOURCES.find((word) => word === input.source);
  if (credited !== undefined) lines.push({ kind: credited });
  if (input.offlineCopyAt) lines.push({ kind: 'saved', at: input.offlineCopyAt });
  return lines;
}

/** What the site's rich document is doing (Task 6's hook returns it). */
export type SiteDetailsState =
  | { kind: 'loading' }
  | { kind: 'fresh'; details: SiteDetails | null }
  | { kind: 'copy'; details: SiteDetails; fetchedAt: string; offline: boolean }
  | { kind: 'unavailable' };

/** Only a place known to have detail, with no copy and a failed fetch, says it loads online. */
export const showsQuietLine = (site: Pick<DiveSite, 'research' | 'notice'>, state: SiteDetailsState): boolean =>
  (site.research === 'verified' || site.notice !== null) && state.kind === 'unavailable';

export const diveSummaryShown = (diveCount: number): boolean => diveCount > 0;

export const DIVES_SHOWN = 2;
export const showsAllDivesRow = (count: number): boolean => count > DIVES_SHOWN;
