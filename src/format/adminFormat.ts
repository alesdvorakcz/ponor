import { SUGGESTIBLE_WIRE_NAMES } from '../domain/suggestion';
import { wordsOf } from '../domain/words';
import type { PlaceKind } from '../domain/placePicker';
import { activeLanguage, t, type TranslationKey } from '../i18n';
import {
  formatAltitude,
  formatCoordinates,
  formatDistance,
  formatPlaceTokens,
  formatSalinity,
  formatWaterBody,
  METADATA_SEPARATOR,
} from './display';

/**
 * **How the admin area words a time and a distance** (#56): a waiting thing's age as *3 days* (a
 * row's kicker, the list's subtitle) or *3 days ago* (a pane's *From …* line), a past day as *2 Dec*,
 * a distance as *120 m* / *1.4 km*. Whole units, rounded down, never under one minute, hours up to a day: the admin reads
 * *how long has it waited*, not a stopwatch.
 */
export type AgeUnit = 'minutes' | 'hours' | 'days';

export function ageOf(iso: string | null, now: number = Date.now()): { unit: AgeUnit; count: number } | null {
  if (iso === null) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const minutes = Math.max(1, Math.floor((now - then) / 60_000));
  if (minutes < 60) return { unit: 'minutes', count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: 'hours', count: hours };
  return { unit: 'days', count: Math.floor(hours / 24) };
}

/** *3 days*; `null` for a time the server did not give or that cannot be read. */
export function ageText(iso: string | null, now?: number): string | null {
  const age = ageOf(iso, now);
  return age === null ? null : t(`admin.age.${age.unit}`, { count: age.count });
}

/** *3 days ago*. */
export function agoText(iso: string | null, now?: number): string | null {
  const age = ageOf(iso, now);
  return age === null ? null : t(`admin.ago.${age.unit}`, { count: age.count });
}

/** *2 Dec* / *2. 12.*: the day in the diver's language, without the year. `''` for a time that cannot be read. */
export function shortDate(iso: string | null): string {
  if (iso === null) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleDateString(activeLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', { day: 'numeric', month: 'short' });
}

/** *14 Oct 2026* / *14. 10. 2026*: a day with its year, for when an account began. `''` for a time that cannot be read. */
export function fullDate(iso: string | null): string {
  if (iso === null) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleDateString(activeLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A distance from the server in metres, as the app words one (*120 m*, *1.4 km*). */
export function distanceText(metres: number): string {
  return formatDistance((Number.isFinite(metres) ? Math.max(0, metres) : 0) / 1000, 'metric');
}

/** One row of a place's fields. `depth` carries a site depth for the caller to draw in its band colour. */
export interface FieldRow {
  field: string;
  label: string;
  text: string | null;
  depth?: number;
}

const SITE_ORDER = [
  'country',
  'water_body',
  'salinity',
  'entry',
  'site_types',
  'max_depth_m',
  'altitude_m',
  'position',
  'suitable_for',
  'alt_names',
  'wreck_name',
  'wreck_sunk_year',
  'description',
] as const;

const CENTRE_ORDER = [
  'country',
  'address',
  'phone',
  'email',
  'website',
  'opening_hours',
  'services',
  'agencies',
  'position',
  'alt_names',
  'description',
] as const;

const TEXT = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
const NUMBER = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * **A place's fields as rows** the admin's panes draw, the board's order, over the place's wire names
 * (`admin_place`'s `fields`). A field the place does not hold, and a key this build has no row for, is
 * left out — a pane never throws on odd data, and never prints a server key as a label. The name is
 * the pane's title, not a row.
 */
export function fieldRows(kind: PlaceKind, fields: Readonly<Record<string, unknown>>): FieldRow[] {
  const rows: FieldRow[] = [];
  for (const field of kind === 'site' ? SITE_ORDER : CENTRE_ORDER) {
    const label = t(`admin.field.${field}`);
    const value = fields[field];
    switch (field) {
      case 'position': {
        const text = formatCoordinates(NUMBER(fields.latitude), NUMBER(fields.longitude));
        if (text !== null) rows.push({ field, label, text });
        break;
      }
      case 'max_depth_m': {
        const depth = NUMBER(value);
        if (depth !== null && depth >= 0) rows.push({ field, label, text: null, depth });
        break;
      }
      case 'altitude_m': {
        const text = formatAltitude(NUMBER(value), 'metric');
        if (text !== null) rows.push({ field, label, text });
        break;
      }
      case 'wreck_sunk_year': {
        const year = NUMBER(value);
        if (year !== null) rows.push({ field, label, text: String(year) });
        break;
      }
      case 'entry':
      case 'site_types':
      case 'services':
      case 'agencies': {
        const text = formatPlaceTokens(field === 'site_types' ? 'siteTypes' : field, value);
        if (text !== null) rows.push({ field, label, text });
        break;
      }
      case 'suitable_for':
      case 'alt_names': {
        const words = wordsOf(value);
        if (words.length > 0) rows.push({ field, label, text: words.join(field === 'alt_names' ? METADATA_SEPARATOR : ', ') });
        break;
      }
      case 'water_body': {
        const text = TEXT(value);
        if (text !== null) rows.push({ field, label, text: formatWaterBody(text as Parameters<typeof formatWaterBody>[0]) });
        break;
      }
      case 'salinity': {
        const text = TEXT(value);
        if (text !== null) rows.push({ field, label, text: formatSalinity(text as Parameters<typeof formatSalinity>[0]) });
        break;
      }
      default: {
        const text = TEXT(value);
        if (text !== null) rows.push({ field, label, text });
      }
    }
  }
  return rows;
}

/** The place's own name from its fields, `null` for none. */
export function placeName(fields: Readonly<Record<string, unknown>>): string | null {
  return TEXT(fields.name);
}

/** One side of a suggestion's table: the words, or `null` for none; a site depth carries `depth` for its band colour. */
export interface CompareCell {
  text: string | null;
  depth?: number;
}

export interface CompareRow {
  field: string;
  label: string;
  now: CompareCell;
  suggested: CompareCell;
}

const rawOf = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  return JSON.stringify(value) ?? null;
};

function cellOf(kind: PlaceKind, field: string, source: Readonly<Record<string, unknown>>): CompareCell {
  if (field === 'name') return { text: TEXT(source.name) };
  const isPosition = field === 'position';
  const row = fieldRows(kind, isPosition ? { latitude: source.latitude, longitude: source.longitude } : { [field]: source[field] }).find(
    (candidate) => candidate.field === field,
  );
  if (row !== undefined) return row.depth !== undefined ? { text: null, depth: row.depth } : { text: row.text };
  // A known field this build cannot word (a negative depth, a year that is not a number, half a position): its raw value, not a dash.
  if (isPosition) {
    const parts = [source.latitude, source.longitude].map(rawOf);
    return { text: parts.every((part) => part === null) ? null : parts.map((part) => part ?? '—').join(', ') };
  }
  return { text: rawOf(source[field]) };
}

/** The place's value of one field (`position` takes the pair) worded read-only, as the suggestion's table words it. */
export function nowCell(kind: PlaceKind, field: string, source: Readonly<Record<string, unknown>>): CompareCell {
  return cellOf(kind, field, source);
}

/**
 * **A suggestion's fields, one row each, now beside suggested** (#56): the keys of `proposed` in the
 * place's own order (the position pair as one *Position* row), values worded as the app words them
 * (`fieldRows`). `current` is what the queue row holds, and `fallback` the place's own fields for a key
 * it leaves out. A key this build has no row for is shown as raw text under its own name — a pane never
 * throws on odd data and never hides what the diver sent.
 */
export function compareRows(
  kind: PlaceKind,
  proposed: Readonly<Record<string, unknown>> | null,
  current: Readonly<Record<string, unknown>> | null,
  fallback: Readonly<Record<string, unknown>>,
): CompareRow[] {
  const sent = proposed ?? {};
  const now = (key: string): unknown => (current !== null && Object.hasOwn(current, key) ? current[key] : fallback[key]);
  const nowOf = (fields: readonly string[]): Record<string, unknown> => Object.fromEntries(fields.map((key) => [key, now(key)]));
  const known = SUGGESTIBLE_WIRE_NAMES[kind];
  const rows: CompareRow[] = [];
  for (const field of known) {
    if (field === 'latitude' || field === 'longitude' || !Object.hasOwn(sent, field)) continue;
    rows.push({ field, label: t(`admin.field.${field}` as TranslationKey), now: cellOf(kind, field, nowOf([field])), suggested: cellOf(kind, field, sent) });
  }
  if (Object.hasOwn(sent, 'latitude') || Object.hasOwn(sent, 'longitude')) {
    rows.push({
      field: 'position',
      label: t('admin.field.position'),
      now: cellOf(kind, 'position', nowOf(['latitude', 'longitude'])),
      suggested: cellOf(kind, 'position', sent),
    });
  }
  for (const key of Object.keys(sent)) {
    if (!known.includes(key)) rows.push({ field: key, label: key, now: { text: rawOf(now(key)) }, suggested: { text: rawOf(sent[key]) } });
  }
  return rows;
}
