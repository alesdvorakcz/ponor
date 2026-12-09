import type { PlaceKind } from './placePicker';
import type { DiveCenter, DiveSite } from './types';

/**
 * **What a suggestion carries** (#54, strip 5): only the fields the diver changed, under the
 * server's column names (`suggest_site_edit` / `suggest_center_edit` read nothing else). The
 * pairs are the allow-list's; a field outside it cannot be sent, so it cannot be added here by
 * accident.
 */
const SITE_FIELDS: readonly (readonly [wire: string, key: keyof DiveSite])[] = [
  ['name', 'name'],
  ['country', 'country'],
  ['salinity', 'salinity'],
  ['water_body', 'waterBody'],
  ['entry', 'entry'],
  ['max_depth_m', 'maxDepthM'],
  ['altitude_m', 'altitudeM'],
  ['site_types', 'siteTypes'],
  ['suitable_for', 'suitableFor'],
  ['alt_names', 'altNames'],
  ['description', 'description'],
  ['wreck_name', 'wreckName'],
  ['wreck_sunk_year', 'wreckSunkYear'],
];

const CENTRE_FIELDS: readonly (readonly [wire: string, key: keyof DiveCenter])[] = [
  ['name', 'name'],
  ['country', 'country'],
  ['website', 'website'],
  ['address', 'address'],
  ['phone', 'phone'],
  ['email', 'email'],
  ['opening_hours', 'openingHours'],
  ['services', 'services'],
  ['agencies', 'agencies'],
  ['description', 'description'],
];

/** The two field lists by kind — `[wire name, row key]` — without the position pair. */
export const PLACE_FIELDS: Record<PlaceKind, readonly (readonly [wire: string, key: string])[]> = {
  site: SITE_FIELDS,
  center: CENTRE_FIELDS,
};

/**
 * Every wire name a suggestion may carry, by kind: the column lists above plus the position pair, which
 * `suggestionFields` adds itself. `catalogueRpcParity.test.ts` holds this to the server's
 * `suggestible_fields`, since a name the server does not list refuses the whole suggestion (`42703`).
 */
export const SUGGESTIBLE_WIRE_NAMES: Record<PlaceKind, readonly string[]> = {
  site: [...SITE_FIELDS.map(([wire]) => wire), 'latitude', 'longitude'],
  center: [...CENTRE_FIELDS.map(([wire]) => wire), 'latitude', 'longitude'],
};

/** The row key a wire field has, for `sameValue`'s set-or-not rule; the position's halves are their own. */
export function placeFieldKey(kind: PlaceKind, wire: string): string {
  return PLACE_FIELDS[kind].find(([name]) => name === wire)?.[1] ?? wire;
}

/** Fields that are sets: the order the diver tapped them in is not a change. */
const SETS: ReadonlySet<string> = new Set(['entry', 'siteTypes', 'services', 'agencies']);

/** A value as the row would hold it: text trimmed, `''` the same as nothing. */
function plain(value: unknown): unknown {
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  return value ?? null;
}

export function sameValue(key: string, a: unknown, b: unknown): boolean {
  const left = plain(a);
  const right = plain(b);
  if (Array.isArray(left) && Array.isArray(right)) {
    const [x, y] = SETS.has(key) ? [[...left].sort(), [...right].sort()] : [left, right];
    return x.length === y.length && x.every((item, at) => item === y[at]);
  }
  return left === right;
}

/**
 * The fields of `edited` that differ from `original`, as the suggestion's `fields`. `edited` holds
 * the page's values by the rows' own names; a key it leaves out (`undefined`) is not part of the
 * suggestion. Two rules the server enforces too, kept here so the phone never sends what it would
 * refuse: a **position** goes as a pair or not at all, and never as a clear; a **name** is never
 * cleared.
 */
export function suggestionFields(
  kind: PlaceKind,
  original: DiveSite | DiveCenter,
  edited: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const was = original as unknown as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const [wire, key] of kind === 'site' ? SITE_FIELDS : CENTRE_FIELDS) {
    const next = edited[key];
    if (next === undefined || (key === 'name' && plain(next) === null)) continue;
    if (!sameValue(key, was[key], next)) fields[wire] = plain(next);
  }
  const { latitude, longitude } = edited;
  if (typeof latitude === 'number' && typeof longitude === 'number' && (latitude !== was.latitude || longitude !== was.longitude)) {
    fields.latitude = latitude;
    fields.longitude = longitude;
  }
  return fields;
}

/**
 * The fields of `fields` (wire names) whose value is not `place`'s, by `sameValue` — the one rule of
 * "the same value" (#55). **The position goes as a pair or not at all**: both halves when either
 * differs, neither when both are the place's own. What the Suggest page sends to everyone (a field
 * set back to the public value suggests nothing), and what the diver's version keeps
 * (`db/placeVersions.ts` folds a field equal to the public one away).
 */
export function fieldsUnlike(
  kind: PlaceKind,
  fields: Readonly<Record<string, unknown>>,
  place: DiveSite | DiveCenter,
): Record<string, unknown> {
  const was = place as unknown as Record<string, unknown>;
  const has = (wire: string) => Object.prototype.hasOwnProperty.call(fields, wire);
  const out: Record<string, unknown> = {};
  for (const [wire, value] of Object.entries(fields)) {
    if (wire === 'latitude' || wire === 'longitude') continue;
    const key = placeFieldKey(kind, wire);
    if (!sameValue(key, value, was[key])) out[wire] = value;
  }
  if (has('latitude') || has('longitude')) {
    const same = sameValue('latitude', fields.latitude, was.latitude) && sameValue('longitude', fields.longitude, was.longitude);
    if (!same) {
      out.latitude = fields.latitude;
      out.longitude = fields.longitude;
    }
  }
  return out;
}

/** How a visit to the Suggest page ended (#55): a suggestion queued, or only the diver's version saved; or, since #57, a report queued from the report page. */
export type SuggestOutcome = 'sent' | 'saved' | 'reported';

/**
 * **The one-time line back on the place's page** (#54, #55 strip 5): the Suggest page marks the place
 * with how the visit ended, and the place's page takes the mark once when it comes back into view
 * and keeps the line until the diver leaves — *Suggestion sent* when a suggestion was queued, *Saved
 * for you* when none was. A module-level flag, not state: the two screens share nothing else, and
 * nothing must survive a restart.
 */
let mark: { placeId: string; outcome: SuggestOutcome } | null = null;

export function markSuggestionSent(placeId: string, outcome: SuggestOutcome): void {
  mark = { placeId, outcome };
}

/** Taking clears the mark whoever it was for, so one never waits for a later, unrelated visit. */
export function takeSuggestionSent(placeId: string): SuggestOutcome | null {
  const mine = mark !== null && mark.placeId === placeId ? mark.outcome : null;
  mark = null;
  return mine;
}
