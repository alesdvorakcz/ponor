import type { PlaceKind } from './placePicker';
import { PLACE_FIELDS, placeFieldKey, sameValue } from './suggestion';
import type { DiveCenter, DiveSite, OwnVersion } from './types';

/** A field of a version by its wire name, or `'position'` for the latitude/longitude pair. */
export type OwnField = string;

/** `yours`: the diver's value differs from the public one. `waiting`: and a suggestion of it is pending. */
export type OwnFieldState = 'yours' | 'waiting';

/** The part of a queued suggestion this reads (`db/suggestionQueue.ts`' `QueuedSuggestion` satisfies it). */
export type QueuedFields = {
  readonly placeId: string;
  readonly fields: Readonly<Record<string, unknown>>;
};

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The fields that hold a number, by wire name; `fitsField` reads every other non-list field as text. */
const NUMBER_FIELDS: ReadonlySet<string> = new Set(['max_depth_m', 'altitude_m', 'wreck_sunk_year']);

/** The fields that hold a list of words, by wire name — never null on the row (`[]` when empty). */
const LIST_FIELDS: ReadonlySet<string> = new Set(['entry', 'site_types', 'alt_names', 'services', 'agencies']);

/**
 * **Whether a version's value fits its field** (by wire name), so it may be laid over the place: a list
 * field takes a list of strings (`[]` included, never null); a number field a finite number or null;
 * every other field text or null. A value that does not fit — a hand-written row, another build's — is
 * read as if the version did not hold it: the place reads public for that field, and `fieldStates` and
 * `heldEmpty` say nothing about it. A row on screen never takes a value its type cannot hold. The
 * position is vetted as a pair (`heldPosition`).
 */
export function fitsField(wire: string, value: unknown): boolean {
  if (LIST_FIELDS.has(wire)) return Array.isArray(value) && value.every((item) => typeof item === 'string');
  if (value === null) return true;
  return NUMBER_FIELDS.has(wire) ? isNumber(value) : typeof value === 'string';
}

/** What `heldValue` answers for a field the version does not hold, or holds a value of that does not fit. */
const ABSENT: unique symbol = Symbol('absent');

/** The version's value for `wire` when it holds one that fits the field; `ABSENT` otherwise. */
function heldValue(version: OwnVersion, wire: string): unknown {
  if (!Object.prototype.hasOwnProperty.call(version.fields, wire)) return ABSENT;
  const value = version.fields[wire];
  return fitsField(wire, value) ? value : ABSENT;
}

/** The version's position, only when it holds both halves as numbers. */
function heldPosition(version: OwnVersion): { latitude: number; longitude: number } | null {
  const { latitude, longitude } = version.fields;
  return isNumber(latitude) && isNumber(longitude) ? { latitude, longitude } : null;
}

function overlay<T extends DiveSite | DiveCenter>(
  kind: PlaceKind,
  place: T,
  version: OwnVersion | null | undefined,
): T {
  if (!version || version.kind !== kind) return place;
  const next: Record<string, unknown> = { ...(place as unknown as Record<string, unknown>) };
  let changed = false;
  for (const [wire, key] of PLACE_FIELDS[kind]) {
    const value = heldValue(version, wire);
    if (value === ABSENT) continue;
    next[key] = value;
    changed = true;
  }
  const position = heldPosition(version);
  if (position) {
    next.latitude = position.latitude;
    next.longitude = position.longitude;
    changed = true;
  }
  return changed ? (next as unknown as T) : place;
}

/** The site as the diver sees it: their version laid over the public row. Reading only, never writing. */
export function overlaySite(site: DiveSite, version: OwnVersion | null | undefined): DiveSite {
  return overlay('site', site, version);
}

/** The centre as the diver sees it. */
export function overlayCenter(center: DiveCenter, version: OwnVersion | null | undefined): DiveCenter {
  return overlay('center', center, version);
}

/** Every row with its version laid over; the input array itself when no row has one. */
export function overlayPlaces<T extends DiveSite | DiveCenter>(
  kind: PlaceKind,
  rows: readonly T[],
  versions: ReadonlyMap<string, OwnVersion>,
): T[] {
  if (!rows.some((row) => versions.has(row.id))) return rows as T[];
  return rows.map((row) => overlay(kind, row, versions.get(row.id)));
}

/**
 * Which fields of the place are the diver's, and which of those wait for approval. Only fields the
 * version holds, with a value that fits the field (`fitsField`), that differ from the public value appear. A field waits when the version's `waiting`
 * marks it, or a queued suggestion for this place proposes the value the version holds. The position
 * is one value (`'position'`): held only as a pair, waiting only when both halves are marked or both
 * proposed.
 */
export function fieldStates(
  kind: PlaceKind,
  publicPlace: DiveSite | DiveCenter,
  version: OwnVersion | null,
  queued: readonly QueuedFields[],
): ReadonlyMap<OwnField, OwnFieldState> {
  const states = new Map<OwnField, OwnFieldState>();
  if (!version || version.kind !== kind) return states;
  const place = publicPlace as unknown as Record<string, unknown>;
  const mine = queued.filter((entry) => entry.placeId === publicPlace.id);
  const proposes = (wire: string, held: unknown): boolean =>
    mine.some(
      (entry) =>
        Object.prototype.hasOwnProperty.call(entry.fields, wire) &&
        sameValue(placeFieldKey(kind, wire), entry.fields[wire], held),
    );

  for (const [wire, key] of PLACE_FIELDS[kind]) {
    const held = heldValue(version, wire);
    if (held === ABSENT || sameValue(key, held, place[key])) continue;
    states.set(wire, version.waiting[wire] !== undefined || proposes(wire, held) ? 'waiting' : 'yours');
  }

  const position = heldPosition(version);
  if (position && !(sameValue('latitude', position.latitude, place.latitude) && sameValue('longitude', position.longitude, place.longitude))) {
    const marked = version.waiting.latitude !== undefined && version.waiting.longitude !== undefined;
    const queuedBoth = proposes('latitude', position.latitude) && proposes('longitude', position.longitude);
    states.set('position', marked || queuedBoth ? 'waiting' : 'yours');
  }
  return states;
}

/**
 * **Whether the diver emptied `field` for themselves** (#55, strip 3b's last frame): the version holds
 * it, and holds nothing in it — no value, blank text, or a list with no word in it (the Suggest form
 * clears anything but the name and the position). The place's page keeps such a field's row, with
 * *(hidden)* in the value's place and the line under it, so the diver can take the public value back —
 * a tile field, with no tile to draw, its named line under the tiles (the owner's call of 2026-12-09);
 * a field the page leaves out for any other reason has neither. The position is never emptied.
 */
export function heldEmpty(version: OwnVersion | null, field: OwnField): boolean {
  if (version === null || field === 'position') return false;
  const value = heldValue(version, field);
  if (value === ABSENT) return false;
  if (value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.every((item) => typeof item !== 'string' || item.trim() === '');
  return false;
}
