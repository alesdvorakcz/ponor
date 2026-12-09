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
    if (!Object.prototype.hasOwnProperty.call(version.fields, wire)) continue;
    next[key] = version.fields[wire];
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
 * version holds that differ from the public value appear. A field waits when the version's `waiting`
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
    if (!Object.prototype.hasOwnProperty.call(version.fields, wire)) continue;
    const held = version.fields[wire];
    if (sameValue(key, held, place[key])) continue;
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
 * clears anything but the name and the position). The place's page keeps such a field's line where the
 * field stood, named, though it draws nothing else for it, so the diver can take the public value back;
 * a field the page leaves out for any other reason has no line. The position is never emptied.
 */
export function heldEmpty(version: OwnVersion | null, field: OwnField): boolean {
  if (version === null || field === 'position' || !Object.prototype.hasOwnProperty.call(version.fields, field)) {
    return false;
  }
  const value = version.fields[field];
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.every((item) => typeof item !== 'string' || item.trim() === '');
  return false;
}
