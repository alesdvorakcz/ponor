import type { SupabaseClient } from '@supabase/supabase-js';

import type { PlaceKind } from '../domain/placePicker';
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

// ─── A place's page, its list, a diver's page (#43, the third part) ───────────────────────

/** A range over at least three dives; from ten up without the tenth at either end (file 19). */
export interface DiversRange {
  low: number;
  high: number;
  dives: number;
}

export interface Average {
  average: number;
  divers: number;
}

/** What the divers' dives at a site come to, named and anonymous alike; each null under three dives. */
export interface SiteFigures {
  visibilityM: DiversRange | null;
  /** The judged word most of them chose. */
  visibility: { value: Visibility; dives: number } | null;
  /** The level, 0 to 3, most of them chose. */
  current: { value: number; dives: number } | null;
  waterTempC: DiversRange | null;
  /** January first; a month nobody gave a temperature for is null. Null when there are under three in all. */
  waterByMonth: ({ average: number; dives: number } | null)[] | null;
}

/** A centre's four more ratings, each from five of them up. */
export const CENTRE_ASPECTS = ['boat', 'guides', 'safety', 'value'] as const;
export type CentreAspect = (typeof CENTRE_ASPECTS)[number];

export interface PlaceReviews {
  /** From three divers up, each counted once by their newest. */
  rating: Average | null;
  site: SiteFigures;
  aspects: Record<CentreAspect, Average | null>;
  /** How many there are with words, and how many divers stand there without. */
  counts: { words: number; stars: number };
  mine: Review | null;
  /** The newest with words, without the reader's own. */
  reviews: Review[];
  /** The newest without words, and only while there is none with them. */
  stars: Review[];
}

/** Where the next page of a list starts: a place in the order, so a review deleted meanwhile breaks nothing. */
export interface ReviewCursor {
  day: string;
  id: string;
}

export interface ReviewPage {
  reviews: Review[];
  next: ReviewCursor | null;
}

/** A review on its writer's page, with the place it is about. */
export interface PlacedReview extends Review {
  place: { kind: PlaceKind; id: string; name: string | null };
}

export interface DiverPage {
  name: string | null;
  username: string | null;
  /** Null when they do not show it. */
  dives: number | null;
  /** Their reviews with words, the only ones the page lists. */
  count: number;
  reviews: PlacedReview[];
  next: ReviewCursor | null;
}

export interface Block {
  id: string;
  name: string | null;
  username: string | null;
}

/** The server's word for a kind of place; the app says `center`. */
const SERVER_KIND: Record<PlaceKind, string> = { site: 'site', center: 'centre' };

export const REVIEW_RPC = {
  place: 'place_reviews',
  list: 'review_list',
  diver: 'diver_reviews',
  block: 'block_diver',
  unblock: 'unblock_diver',
  blocks: 'my_blocks',
} as const;

const count = (value: unknown): number => num(value) ?? 0;

function averageOf(value: unknown): Average | null {
  if (!isObject(value)) return null;
  const average = num(value.average);
  return average === null ? null : { average, divers: count(value.divers) };
}

function rangeOf(value: unknown): DiversRange | null {
  if (!isObject(value)) return null;
  const low = num(value.low);
  const high = num(value.high);
  return low === null || high === null ? null : { low, high, dives: count(value.dives) };
}

const reviewsOf = (value: unknown): Review[] =>
  (Array.isArray(value) ? value : []).map(reviewOf).filter((review): review is Review => review !== null);

function cursorOf(value: unknown): ReviewCursor | null {
  if (!isObject(value)) return null;
  const day = str(value.day);
  const id = str(value.id);
  return day === null || id === null ? null : { day, id };
}

/** Null when the server has no such public place to speak of. */
export function placeReviewsOf(value: unknown): PlaceReviews | null {
  if (!isObject(value)) return null;
  const figures = isObject(value.figures) ? value.figures : {};
  const counts = isObject(value.counts) ? value.counts : {};
  const visibility = isObject(figures.visibility) ? figures.visibility : null;
  const current = isObject(figures.current) ? figures.current : null;
  const level = current === null ? null : num(current.value);
  const word = visibility === null ? null : str(visibility.value);
  return {
    rating: averageOf(figures.rating),
    site: {
      visibilityM: rangeOf(figures.visibility_m),
      visibility: word === null ? null : { value: word as Visibility, dives: count(visibility?.dives) },
      current: level === null ? null : { value: level, dives: count(current?.dives) },
      waterTempC: rangeOf(figures.water_temp_c),
      waterByMonth: Array.isArray(figures.water_by_month)
        ? Array.from({ length: 12 }, (_, month) => {
            const at = (figures.water_by_month as unknown[])[month];
            const average = isObject(at) ? num(at.average) : null;
            return average === null ? null : { average, dives: count((at as Json).dives) };
          })
        : null,
    },
    aspects: {
      boat: averageOf(figures.boat),
      guides: averageOf(figures.guides),
      safety: averageOf(figures.safety),
      value: averageOf(figures.value),
    },
    counts: { words: count(counts.words), stars: count(counts.stars) },
    mine: reviewOf(value.mine),
    reviews: reviewsOf(value.reviews),
    stars: reviewsOf(value.stars),
  };
}

/** A failed call, thrown or answered, is one error: nothing on a page words the server's own. */
async function call(client: SupabaseClient, rpc: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client.rpc(rpc, args);
  if (error !== null && error !== undefined) throw new Error(`${rpc}: the server refused the call`, { cause: error });
  return data;
}

/** What a place's page draws. Null for a place the server does not show to this reader. */
export async function fetchPlaceReviews(client: SupabaseClient, kind: PlaceKind, id: string, limit?: number): Promise<PlaceReviews | null> {
  return placeReviewsOf(
    await call(client, REVIEW_RPC.place, { p_kind: SERVER_KIND[kind], p_id: id, ...(limit === undefined ? {} : { p_limit: limit }) }),
  );
}

/** One page of a place's reviews, with words or without, the newest day first. */
export async function fetchReviewPage(
  client: SupabaseClient,
  args: { kind: PlaceKind; id: string; withWords: boolean; limit: number; after: ReviewCursor | null },
): Promise<ReviewPage> {
  const data = await call(client, REVIEW_RPC.list, {
    p_kind: SERVER_KIND[args.kind],
    p_id: args.id,
    p_with_words: args.withWords,
    p_limit: args.limit,
    p_after_day: args.after?.day ?? null,
    p_after: args.after?.id ?? null,
  });
  const row = isObject(data) ? data : {};
  return { reviews: reviewsOf(row.reviews), next: cursorOf(row.next) };
}

/** The page of whoever wrote `review`: a review leads to its writer, so no diver's id is ever handed out. Null when it can no longer be read. */
export async function fetchDiverPage(client: SupabaseClient, review: string, limit: number, after: ReviewCursor | null): Promise<DiverPage | null> {
  const data = await call(client, REVIEW_RPC.diver, {
    p_review: review,
    p_limit: limit,
    p_after_day: after?.day ?? null,
    p_after: after?.id ?? null,
  });
  if (!isObject(data)) return null;
  return {
    name: str(data.name),
    username: str(data.username),
    dives: num(data.dives),
    count: count(data.count),
    reviews: (Array.isArray(data.reviews) ? data.reviews : []).flatMap((row) => {
      const review = reviewOf(row);
      const place = isObject(row) && isObject(row.place) ? row.place : null;
      const id = place === null ? null : str(place.id);
      if (review === null || place === null || id === null) return [];
      return [{ ...review, place: { kind: place.kind === 'centre' ? ('center' as const) : ('site' as const), id, name: str(place.name) } }];
    }),
    next: cursorOf(data.next),
  };
}

/** The reader stops seeing what the writer of `review` writes, here and everywhere, and nobody tells them. */
export async function blockDiver(client: SupabaseClient, review: string): Promise<void> {
  await call(client, REVIEW_RPC.block, { p_review: review });
}

export async function unblockDiver(client: SupabaseClient, block: string): Promise<void> {
  await call(client, REVIEW_RPC.unblock, { p_id: block });
}

/** Whom the reader blocks, the newest first. */
export async function fetchBlocks(client: SupabaseClient): Promise<Block[]> {
  const data = await call(client, REVIEW_RPC.blocks);
  return (Array.isArray(data) ? data : []).filter(isObject).flatMap((row) => {
    const id = str(row.id);
    return id === null ? [] : [{ id, name: str(row.name), username: str(row.username) }];
  });
}
