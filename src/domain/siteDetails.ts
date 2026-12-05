/**
 * **A site's researched detail, as the phone reads it** (#91, DESIGN.md §6).
 *
 * The server's `site_details` (file 9) returns one JSON document per researched site, and the phone
 * keeps it as it came (`db/siteDetailsCache.ts`). This module is the one reader of that document,
 * and it is **tolerant by design**: the document grows after release (species, #45), it is written
 * by an import rather than by this app, and a page must never crash on another build's data (#65).
 * So it keeps every well-formed part and skips each malformed one on its own — a highlight that is
 * not a sourced text, a source number that is not a positive integer, a month outside 1–12 — and a
 * word it does not know (a source's `kind`, the current) is kept as the word, §10's store-and-flag.
 *
 * Every text carries the numbers of the sources it rests on; `sources` lists them for the foot of
 * the page. A `diver` source is an accepted suggestion (#93) and has no URL.
 */

/** A text and the numbers (`SiteSource['n']`) of the sources it rests on. */
export interface SourcedText {
  text: string;
  sources: number[];
}

export interface SiteSource {
  /** Its number on the page, from 1; what a `SourcedText` refers to. */
  n: number;
  /** `wikipedia` · `wikivoyage` · `official` · `article` · `dive_center` · `directory` · `diver` · `other`. */
  kind: string | null;
  url: string | null;
  title: string | null;
  publisher: string | null;
  readAt: string | null;
}

export interface SiteConditions {
  visibilityMinM: number | null;
  visibilityMaxM: number | null;
  /** `none` · `mild` · `moderate` · `strong` · `variable`. */
  current: string | null;
  /** Months 1–12, as the sources give them; empty when none do. */
  bestMonths: number[];
  waterTempMinC: number | null;
  waterTempMaxC: number | null;
}

/** Every figure found for one disputed field (`max_depth_m`, `wreck_sunk_year` …), and who gives it. */
export interface FieldVariants {
  field: string;
  values: { value: number | string; sources: number[] }[];
}

export interface SiteDetails {
  siteId: string;
  history: SourcedText | null;
  highlights: SourcedText[];
  hazards: SourcedText[];
  conditions: SiteConditions;
  variants: FieldVariants[];
  /** The sources' own difficulty wording, shown beside ours when it differs. */
  sourceLevel: SourcedText | null;
  /** The sentence behind a site's `notice`, or behind `research = unclear`. */
  noticeText: SourcedText | null;
  /**
   * The numbers of the sources behind each researched field that is no text of its own
   * (`current`, `visibility_min_m`, `suitable_for` …), by the field's name (#93).
   */
  fieldSources: Readonly<Record<string, number[]>>;
  sources: SiteSource[];
  researchedAt: string | null;
  researchVersion: number | null;
  updatedAt: string | null;
}

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const integerOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

/** A non-blank string, trimmed; anything else is no value. */
const wordOrNull = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const word = value.trim();
  return word === '' ? null : word;
};

/** Source numbers: positive integers only, in the order given. */
const sourceNumbers = (value: unknown): number[] =>
  listOf(value).filter((member): member is number => typeof member === 'number' && Number.isInteger(member) && member > 0);

function sourcedText(value: unknown): SourcedText | null {
  if (!isObject(value)) return null;
  const text = wordOrNull(value.text);
  return text === null ? null : { text, sources: sourceNumbers(value.sources) };
}

const sourcedTexts = (value: unknown): SourcedText[] =>
  listOf(value).flatMap((member) => {
    const parsed = sourcedText(member);
    return parsed === null ? [] : [parsed];
  });

function conditions(value: unknown): SiteConditions {
  const fields = isObject(value) ? value : {};
  return {
    visibilityMinM: numberOrNull(fields.visibility_min_m),
    visibilityMaxM: numberOrNull(fields.visibility_max_m),
    current: wordOrNull(fields.current),
    bestMonths: listOf(fields.best_months).filter(
      (month): month is number => typeof month === 'number' && Number.isInteger(month) && month >= 1 && month <= 12,
    ),
    waterTempMinC: numberOrNull(fields.water_temp_min_c),
    waterTempMaxC: numberOrNull(fields.water_temp_max_c),
  };
}

function variants(value: unknown): FieldVariants[] {
  return listOf(value).flatMap((member) => {
    if (!isObject(member)) return [];
    const field = wordOrNull(member.field);
    const values = listOf(member.values).flatMap((entry) => {
      if (!isObject(entry)) return [];
      const figure = numberOrNull(entry.value) ?? wordOrNull(entry.value);
      return figure === null ? [] : [{ value: figure, sources: sourceNumbers(entry.sources) }];
    });
    // A field with no figure has nothing for the page to say.
    return field === null || values.length === 0 ? [] : [{ field, values }];
  });
}

/** `{ field: [n, …] }`; a field whose value is not a list, and a blank name, are dropped. */
function fieldSources(value: unknown): Record<string, number[]> {
  if (!isObject(value)) return {};
  const found: Record<string, number[]> = {};
  for (const [name, numbers] of Object.entries(value)) {
    const field = wordOrNull(name);
    if (field !== null && Array.isArray(numbers)) found[field] = sourceNumbers(numbers);
  }
  return found;
}

function sources(value: unknown): SiteSource[] {
  return listOf(value).flatMap((member) => {
    if (!isObject(member)) return [];
    const n = integerOrNull(member.n);
    if (n === null || n < 1) return [];
    return [
      {
        n,
        kind: wordOrNull(member.kind),
        url: wordOrNull(member.url),
        title: wordOrNull(member.title),
        publisher: wordOrNull(member.publisher),
        readAt: wordOrNull(member.read_at),
      },
    ];
  });
}

/**
 * The document `site_details` returned, read; or null when it is not one — anything but an object
 * naming its site. A document with nothing but its site reads as an empty page, not a broken one.
 */
export function parseSiteDetails(value: unknown): SiteDetails | null {
  if (!isObject(value)) return null;
  const siteId = wordOrNull(value.site_id);
  if (siteId === null) return null;

  return {
    siteId,
    history: sourcedText(value.history),
    highlights: sourcedTexts(value.highlights),
    hazards: sourcedTexts(value.hazards),
    conditions: conditions(value.conditions),
    variants: variants(value.variants),
    sourceLevel: sourcedText(value.source_level),
    noticeText: sourcedText(value.notice_text),
    fieldSources: fieldSources(value.field_sources),
    sources: sources(value.sources),
    researchedAt: wordOrNull(value.researched_at),
    researchVersion: integerOrNull(value.research_version),
    updatedAt: wordOrNull(value.updated_at),
  };
}
