import type { Visibility, Weather } from '../domain/types';

/**
 * **A review as the server tells it (#43)**: `review_json` in file 19 (`supabase/README.md`), read into
 * the app's own shape. One reader for every call that hands reviews over, so a field is named once.
 *
 * The answer is parsed defensively, as the admin's calls are: a missing field is `null`, a row without an
 * id or a rating is dropped, and nothing here throws on odd data.
 */

export type ReviewState = 'public' | 'held' | 'hidden';

/** What its writer and the admin are told besides what everybody reads. */
export interface ReviewStanding {
  state: ReviewState;
  /** Why the admin hid it, in the admin's words; null unless it is hidden. */
  hiddenReason: string | null;
  /** Until when its words can still be changed (ISO, or `infinity` while its place is not public). */
  editableUntil: string | null;
}

export interface ReviewUpdate {
  /** Null on an update somebody else wrote: only its writer and the admin act on one. */
  id: string | null;
  day: string | null;
  words: string | null;
  rating: number | null;
  standing: ReviewStanding | null;
}

export interface Review {
  id: string;
  /** The name its writer lets others see; null when they sign with the username alone. */
  name: string | null;
  username: string | null;
  /** The day of the dive, or for a centre the day it was written (`YYYY-MM-DD`). */
  day: string | null;
  rating: number;
  words: string | null;
  /** A site's: the dive's conditions, as shared. */
  maxDepthM: number | null;
  waterTempC: number | null;
  visibility: Visibility | null;
  visibilityM: number | null;
  waves: number | null;
  current: number | null;
  surge: number | null;
  weather: Weather | null;
  /** A centre's: the four more ratings, and how many dives the writer has logged with them. */
  boat: number | null;
  guides: number | null;
  safety: number | null;
  value: number | null;
  divesWith: number | null;
  updates: ReviewUpdate[];
  standing: ReviewStanding | null;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const STATES: readonly ReviewState[] = ['public', 'held', 'hidden'];

/** Null when the server did not say: the review is somebody else's. An unknown state is never read as public. */
function standingOf(row: Json): ReviewStanding | null {
  if (typeof row.state !== 'string') return null;
  return {
    state: STATES.find((state) => state === row.state) ?? 'held',
    hiddenReason: str(row.hidden_reason),
    editableUntil: str(row.editable_until),
  };
}

export function reviewOf(value: unknown): Review | null {
  if (!isObject(value)) return null;
  const id = str(value.id);
  const rating = num(value.rating);
  if (id === null || rating === null) return null;
  return {
    id,
    name: str(value.name),
    username: str(value.username),
    day: str(value.day),
    rating,
    words: str(value.words),
    maxDepthM: num(value.max_depth_m),
    waterTempC: num(value.water_temp_c),
    // The server lets only the app's own words through (file 19), and the formatters read an unknown one as it is.
    visibility: str(value.visibility) as Visibility | null,
    visibilityM: num(value.visibility_m),
    waves: num(value.waves),
    current: num(value.current),
    surge: num(value.surge),
    weather: str(value.weather) as Weather | null,
    boat: num(value.boat),
    guides: num(value.guides),
    safety: num(value.safety),
    value: num(value.value),
    divesWith: num(value.dives_with),
    updates: (Array.isArray(value.updates) ? value.updates : []).filter(isObject).map((row) => ({
      id: str(row.id),
      day: str(row.day),
      words: str(row.words),
      rating: num(row.rating),
      standing: standingOf(row),
    })),
    standing: standingOf(value),
  };
}
