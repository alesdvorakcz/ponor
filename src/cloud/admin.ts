import type { SupabaseClient } from '@supabase/supabase-js';

import type { MapPoint } from '../domain/mapSites';
import type { PlaceKind } from '../domain/placePicker';
import { reviewOf, type Review, type ReviewState } from './reviews';

/**
 * **The admin's calls (#56): the app's typed layer over the admin's server functions.**
 *
 * One call per function, the server's snake_case keys read into camelCase types, and a refusal mapped to
 * a small set of kinds the screens can speak to (`AdminRefusal`). Three rules hold here and nowhere else:
 *
 *  · **Kinds are translated here.** The server says `'centre'`, the app's `PlaceKind` says `'center'`.
 *  · **No server text leaves this file.** A thrown `AdminCallError` says which function refused and
 *    carries the server's error only as its `cause`; nothing here logs.
 *  · **The server's answer is parsed defensively.** A non-object `proposed`/`current` is `null`, a missing
 *    number is `0`, a missing list is empty, an unknown key is ignored, a row that is not an object is
 *    dropped. A panel never throws on odd data.
 *
 * The refusal is read from the error's SQLSTATE `code` before anything about the HTTP status: PostgREST
 * answers a raised `55000` with a 500.
 */

/** Every server function the area calls. */
export const ADMIN_RPC = {
  isAdmin: 'caller_is_admin',
  queue: 'admin_queue',
  researchNotes: 'admin_research_notes',
  place: 'admin_place',
  searchPlaces: 'admin_search_places',
  divers: 'admin_divers',
  diver: 'admin_diver',
  approve: 'admin_approve_place',
  reject: 'admin_reject_place',
  merge: 'admin_merge_place',
  applyEdit: 'admin_apply_place_edit',
  rejectEdit: 'admin_reject_place_edit',
  edit: 'admin_edit_place',
  hide: 'admin_hide_place',
  unhide: 'admin_unhide_place',
  closeReport: 'admin_close_report',
  suspend: 'admin_suspend_diver',
  reinstate: 'admin_reinstate_diver',
  closeNote: 'admin_close_review_note',
  setTrust: 'admin_set_trust',
  setDiverNote: 'admin_set_diver_note',
  setTrustedAfter: 'admin_set_trusted_after',
  markResearch: 'admin_mark_research',
  unmarkResearch: 'admin_unmark_research',
  keepName: 'admin_keep_name',
  removeName: 'admin_remove_name',
  newUsername: 'admin_new_username',
  review: 'admin_review',
  hideReview: 'admin_hide_review',
  showReview: 'admin_show_review',
  dismissReview: 'admin_dismiss_review',
} as const;

/** What a refused call comes to for the screen (spec, *What a refusal says*). */
export type AdminRefusal = 'notAdmin' | 'signedOut' | 'gone' | 'changed' | 'invalid' | 'unreachable';

/**
 * By SQLSTATE. No code (a fetch failure, a 5xx), an unknown one, and `PGRST202` (a server that has not
 * got the function yet) are all `unreachable`.
 */
export function refusalOf(error: unknown): AdminRefusal {
  // A call that has already been mapped (`AdminCallError`) carries its refusal and no `code`.
  if (error instanceof AdminCallError) return error.refusal;
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  switch (code) {
    case '42501':
      return 'notAdmin';
    case '28000':
    // PostgREST's own JWT answers: a missing, malformed or expired token is a session that ended.
    case 'PGRST301':
    case 'PGRST302':
    case 'PGRST303':
      return 'signedOut';
    case 'P0002':
      return 'gone';
    case '55000':
      return 'changed';
    case '22023':
    case '22001':
    case '42703':
    case '22P02':
      return 'invalid';
    default:
      return 'unreachable';
  }
}

/** Thrown by every call on any failure; the message never carries the server's text. */
export class AdminCallError extends Error {
  readonly refusal: AdminRefusal;

  constructor(rpc: string, cause: unknown) {
    super(`${rpc}: the server refused the call`, { cause });
    this.name = 'AdminCallError';
    this.refusal = refusalOf(cause);
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────────────────

export interface NearbyPlace {
  id: string;
  name: string | null;
  status: string | null;
  distanceM: number;
  position: MapPoint | null;
}

export type QueueItemKind = 'place' | 'suggestion' | 'report' | 'name' | 'review';

/** Which of a diver's two a name item (#147) is about. */
export type NameWhich = 'name' | 'username';

export interface QueueItem {
  item: QueueItemKind;
  kind: PlaceKind;
  placeId: string;
  /** The suggestion's, report's or review's id; null for a place. */
  editId: string | null;
  name: string | null;
  diver: string | null;
  diverEmail: string | null;
  /** Who the diver is to others (#147): the one word a row has room for is `@username` (`diverWord`). */
  diverUsername: string | null;
  diverName: string | null;
  /** A name item's: which of the two holds the listed word; null for any other item. */
  which: NameWhich | null;
  /** Of a place, how many of its maker's were approved before; of a review (#43), how many reports are open. */
  approvals: number;
  createdAt: string | null;
  rejectedAt: string | null;
  rejectionNote: string | null;
  nearby: NearbyPlace[];
  /** Where a suggestion came from; of a review, why it waits (`report`, `word`, `again` or `update`). */
  origin: string | null;
  note: string | null;
  /** A suggestion's fields as the diver sent them; null unless an object. */
  proposed: Record<string, unknown> | null;
  /** The place's values for the same fields; null unless an object. */
  current: Record<string, unknown> | null;
  reason: string | null;
  flagged: boolean;
  position: MapPoint | null;
  researchRequestedAt: string | null;
  placeStatus: string | null;
}

export type ResearchNoteKind = 'name' | 'position' | 'conflict' | 'unconfirmed';
const RESEARCH_KINDS: readonly ResearchNoteKind[] = ['name', 'position', 'conflict', 'unconfirmed'];

export interface ResearchNote {
  id: string;
  kind: ResearchNoteKind;
  note: string | null;
  researchedAt: string | null;
  siteId: string;
  name: string | null;
  country: string | null;
  position: MapPoint | null;
}

export interface ResearchPage {
  total: number;
  byKind: Record<ResearchNoteKind, number>;
  byCountry: { country: string; n: number }[];
  items: ResearchNote[];
}

export interface PlaceFact {
  field: string;
  value: unknown;
  /** The address of the page the value came from (the page research landed on, else the one it named). */
  source: string | null;
  /** The name research gave the source, when it gave one. */
  sourceName: string | null;
  evidenceCheck: string | null;
  scope: string | null;
  published: boolean;
}

export interface PlaceNote {
  id: string;
  kind: string | null;
  note: string | null;
  researchedAt: string | null;
}

export interface AdminPlace {
  kind: PlaceKind;
  id: string;
  fields: Record<string, unknown>;
  status: string | null;
  mergedInto: string | null;
  mergedIntoName: string | null;
  approvedAt: string | null;
  approvedVia: string | null;
  rejectedAt: string | null;
  rejectionNote: string | null;
  createdBy: string | null;
  creatorEmail: string | null;
  /** #147: the one word for who made it (`diverWord`). */
  creatorUsername: string | null;
  createdAt: string | null;
  dives: number;
  openSuggestions: number;
  openReports: number;
  nearby: NearbyPlace[];
  mergedHere: { id: string; name: string | null }[];
  notes: PlaceNote[];
  facts: PlaceFact[];
  researchRequestedAt: string | null;
}

export interface PlaceHit {
  kind: PlaceKind;
  id: string;
  name: string | null;
  status: string | null;
  country: string | null;
  position: MapPoint | null;
  dives: number;
  creatorEmail: string | null;
  creatorUsername: string | null;
  /** The day the place was added (ISO), null when the server did not say. */
  createdAt: string | null;
  mergedIntoName: string | null;
}

export type DiverTrust = 'always' | 'never';

export interface Diver {
  userId: string;
  email: string | null;
  createdAt: string | null;
  /** Places approved through review. */
  approved: number;
  /** Places public now, by any approval path. */
  published: number;
  inReview: number;
  notAdded: number;
  suggestions: number;
  suggestionsApplied: number;
  suggestionsOpen: number;
  reports: number;
  trust: DiverTrust | null;
  trusted: boolean;
  suspendedAt: string | null;
  note: string | null;
  /** #147: who they are to others; a `*FlaggedAt` says a word from the list waits for the admin there. */
  username: string | null;
  name: string | null;
  nameFlaggedAt: string | null;
  usernameFlaggedAt: string | null;
}

/** A place a diver added, as their page lists it. `notAdded`: the admin turned it down. */
export interface DiverPlace {
  kind: PlaceKind;
  id: string;
  name: string | null;
  status: 'active' | 'pending' | 'hidden' | 'merged' | 'notAdded' | null;
  country: string | null;
  dives: number;
  createdAt: string | null;
  mergedIntoName: string | null;
}

/** A suggestion a diver sent, with the place it is about (name and status null when the place is gone). */
export interface DiverSuggestion {
  placeKind: PlaceKind;
  id: string;
  placeId: string;
  placeName: string | null;
  placeStatus: string | null;
  status: 'open' | 'applied' | 'rejected' | null;
  /** The wire names of the fields it changes, sorted. */
  fields: string[];
  createdAt: string | null;
}

/** A review a diver wrote (#43), as their page lists it, whatever it stands at. */
export interface DiverReview {
  placeKind: PlaceKind;
  id: string;
  placeId: string;
  placeName: string | null;
  day: string | null;
  rating: number | null;
  words: string | null;
  state: ReviewState;
}

/** One open report on a review, with who sent it. */
export interface ReviewReport {
  id: string;
  reason: string | null;
  note: string | null;
  createdAt: string | null;
  username: string | null;
  email: string | null;
}

/** A review as the admin opens it (#43): itself with its updates, its place, its writer's record and the open reports. */
export interface AdminReview {
  review: Review;
  /** When it came to where it stands. */
  since: string | null;
  /** Why a held one waits: a listed word in it, or it was written again where an update had been hidden. */
  heldBy: 'word' | 'again' | null;
  /** `status` is null when the place is gone. */
  place: { name: string | null; status: string | null };
  writer: {
    userId: string;
    username: string | null;
    email: string | null;
    suspendedAt: string | null;
    /** How many they have written, and how many others of theirs are hidden. */
    reviews: number;
    hidden: number;
  } | null;
  reports: ReviewReport[];
}

/**
 * One diver's page: the `Diver` and what they added — the newest 200 of each list, with the totals
 * (more than the lists hold when a diver added more). The server names the suggestions `edits`, since
 * `suggestions` in the `Diver` is already their count.
 */
export interface AdminDiverDetail extends Diver {
  places: DiverPlace[];
  placesTotal: number;
  edits: DiverSuggestion[];
  editsTotal: number;
  reviews: DiverReview[];
  reviewsTotal: number;
}

export interface DiverPage {
  total: number;
  trusted: number;
  suspended: number;
  threshold: number;
  items: Diver[];
}

export interface SuspendResult {
  places: number;
  suggestions: number;
  reports: number;
}

// ─── Reading the server's answer ──────────────────────────────────────────────────────────

type Json = Record<string, unknown>;

const SERVER_KIND: Record<PlaceKind, string> = { site: 'site', center: 'centre' };

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asObject = (value: unknown): Json | null => (isObject(value) ? value : null);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

function point(row: Json): MapPoint | null {
  const { latitude, longitude } = row;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
}

const kindOf = (value: unknown): PlaceKind => (value === 'centre' ? 'center' : 'site');

function nearbyOf(value: unknown): NearbyPlace[] {
  return list(value).flatMap((row) => {
    const id = str(row.id);
    return id === null
      ? []
      : [{ id, name: str(row.name), status: str(row.status), distanceM: num(row.distance_m), position: point(row) }];
  });
}

function queueItem(row: Json): QueueItem[] {
  const item = row.item;
  const placeId = str(row.place_id);
  // A name item (#147) is about an account, not a place: its `edit_id` is the account, and stands in.
  const at = item === 'name' ? str(row.edit_id) : placeId;
  if ((item !== 'place' && item !== 'suggestion' && item !== 'report' && item !== 'name' && item !== 'review') || at === null) return [];
  return [
    {
      item,
      kind: kindOf(row.kind),
      placeId: at,
      editId: str(row.edit_id),
      name: str(row.name),
      diver: str(row.diver),
      diverEmail: str(row.diver_email),
      diverUsername: str(row.diver_username),
      diverName: str(row.diver_name),
      which: item === 'name' ? (row.kind === 'username' ? 'username' : 'name') : null,
      approvals: num(row.approvals),
      createdAt: str(row.created_at),
      rejectedAt: str(row.rejected_at),
      rejectionNote: str(row.rejection_note),
      nearby: nearbyOf(row.nearby),
      origin: str(row.origin),
      note: str(row.note),
      proposed: asObject(row.proposed),
      current: asObject(row.current),
      reason: str(row.reason),
      flagged: row.flagged === true,
      position: point(row),
      researchRequestedAt: str(row.research_requested_at),
      placeStatus: str(row.place_status),
    },
  ];
}

/** A fact's source is research's own object (`{ n, kind, url, final_url, … }`); a bare string is an address. */
function factSource(source: unknown): { source: string | null; sourceName: string | null } {
  if (typeof source === 'string') return { source, sourceName: null };
  const root = asObject(source);
  if (root === null) return { source: null, sourceName: null };
  return { source: str(root.final_url) ?? str(root.url), sourceName: str(root.title) ?? str(root.publisher) ?? str(root.name) };
}

function researchNote(row: Json): ResearchNote[] {
  const id = str(row.id);
  const siteId = str(row.site_id);
  const kind = RESEARCH_KINDS.find((candidate) => candidate === row.kind);
  if (id === null || siteId === null || kind === undefined) return [];
  return [
    {
      id,
      kind,
      note: str(row.note),
      researchedAt: str(row.researched_at),
      siteId,
      name: str(row.name),
      country: str(row.country),
      position: point(row),
    },
  ];
}

function researchPage(data: unknown): ResearchPage {
  const root = asObject(data) ?? {};
  const byKind = asObject(root.by_kind) ?? {};
  return {
    total: num(root.total),
    byKind: {
      name: num(byKind.name),
      position: num(byKind.position),
      conflict: num(byKind.conflict),
      unconfirmed: num(byKind.unconfirmed),
    },
    byCountry: list(root.by_country).flatMap((row) => {
      const country = str(row.country);
      return country === null ? [] : [{ country, n: num(row.n) }];
    }),
    items: list(root.items).flatMap(researchNote),
  };
}

function adminPlace(data: unknown): AdminPlace {
  const root = asObject(data) ?? {};
  return {
    kind: kindOf(root.kind),
    id: str(root.id) ?? '',
    fields: asObject(root.fields) ?? {},
    status: str(root.status),
    mergedInto: str(root.merged_into),
    mergedIntoName: str(root.merged_into_name),
    approvedAt: str(root.approved_at),
    approvedVia: str(root.approved_via),
    rejectedAt: str(root.rejected_at),
    rejectionNote: str(root.rejection_note),
    createdBy: str(root.created_by),
    creatorEmail: str(root.creator_email),
    creatorUsername: str(root.creator_username),
    createdAt: str(root.created_at),
    dives: num(root.dives),
    openSuggestions: num(root.open_suggestions),
    openReports: num(root.open_reports),
    nearby: nearbyOf(root.nearby),
    mergedHere: list(root.merged_here).flatMap((row) => {
      const id = str(row.id);
      return id === null ? [] : [{ id, name: str(row.name) }];
    }),
    notes: list(root.notes).flatMap((row) => {
      const id = str(row.id);
      return id === null ? [] : [{ id, kind: str(row.kind), note: str(row.note), researchedAt: str(row.researched_at) }];
    }),
    facts: list(root.facts).flatMap((row) => {
      const field = str(row.field);
      return field === null
        ? []
        : [
            {
              field,
              value: row.value ?? null,
              ...factSource(row.source),
              evidenceCheck: str(row.evidence_check),
              scope: str(row.scope),
              published: row.published === true,
            },
          ];
    }),
    researchRequestedAt: str(root.research_requested_at),
  };
}

function placeHit(row: Json): PlaceHit[] {
  const id = str(row.id);
  if (id === null) return [];
  return [
    {
      kind: kindOf(row.kind),
      id,
      name: str(row.name),
      status: str(row.status),
      country: str(row.country),
      position: point(row),
      dives: num(row.dives),
      creatorEmail: str(row.creator_email),
      creatorUsername: str(row.creator_username),
      createdAt: str(row.created_at),
      mergedIntoName: str(row.merged_into_name),
    },
  ];
}

const PLACE_STATUS = { active: 'active', pending: 'pending', hidden: 'hidden', merged: 'merged', not_added: 'notAdded' } as const;
const EDIT_STATUS = ['open', 'applied', 'rejected'] as const;

function diverPlace(row: Json): DiverPlace[] {
  const id = str(row.id);
  if (id === null) return [];
  const status = typeof row.status === 'string' && Object.hasOwn(PLACE_STATUS, row.status) ? PLACE_STATUS[row.status as keyof typeof PLACE_STATUS] : null;
  return [
    {
      kind: kindOf(row.kind),
      id,
      name: str(row.name),
      status,
      country: str(row.country),
      dives: num(row.dives),
      createdAt: str(row.created_at),
      mergedIntoName: str(row.merged_into_name),
    },
  ];
}

function diverSuggestion(row: Json): DiverSuggestion[] {
  const id = str(row.id);
  const placeId = str(row.place_id);
  if (id === null || placeId === null) return [];
  const status = EDIT_STATUS.find((entry) => entry === row.status) ?? null;
  return [
    {
      placeKind: kindOf(row.kind),
      id,
      placeId,
      placeName: str(row.place_name),
      placeStatus: str(row.place_status),
      status,
      fields: Array.isArray(row.fields) ? row.fields.filter((key): key is string => typeof key === 'string') : [],
      createdAt: str(row.created_at),
    },
  ];
}

const REVIEW_STATE = ['public', 'held', 'hidden'] as const;

function diverReview(row: Json): DiverReview[] {
  const id = str(row.id);
  const placeId = str(row.place_id);
  if (id === null || placeId === null) return [];
  return [
    {
      placeKind: kindOf(row.kind),
      id,
      placeId,
      placeName: str(row.place_name),
      day: str(row.day),
      rating: typeof row.rating === 'number' ? row.rating : null,
      words: str(row.words),
      state: REVIEW_STATE.find((state) => state === row.state) ?? 'held',
    },
  ];
}

function diverOf(row: Json): Diver {
  return {
    userId: str(row.user_id) ?? '',
    email: str(row.email),
    createdAt: str(row.created_at),
    approved: num(row.approved),
    published: num(row.published),
    inReview: num(row.in_review),
    notAdded: num(row.not_added),
    suggestions: num(row.suggestions),
    suggestionsApplied: num(row.suggestions_applied),
    suggestionsOpen: num(row.suggestions_open),
    reports: num(row.reports),
    trust: row.trust === 'always' || row.trust === 'never' ? row.trust : null,
    trusted: row.trusted === true,
    suspendedAt: str(row.suspended_at),
    note: str(row.note),
    username: str(row.username),
    name: str(row.name),
    nameFlaggedAt: str(row.name_flagged_at),
    usernameFlaggedAt: str(row.username_flagged_at),
  };
}

/**
 * **The one word for a diver where a row has room for one** (#147): `@username`, which every account has
 * and no two share; the address only for an account the server has given none yet (a project before
 * *Applying #147*). Null when it knows neither.
 */
export function diverWord(username: string | null, email: string | null): string | null {
  return username !== null ? `@${username}` : email;
}

// ─── The calls ────────────────────────────────────────────────────────────────────────────

/** One call; any failure, thrown or answered, becomes an `AdminCallError`. */
async function call(client: SupabaseClient, rpc: string, args?: Record<string, unknown>): Promise<unknown> {
  let answer: { data: unknown; error: unknown };
  try {
    answer = await client.rpc(rpc, args);
  } catch (error) {
    throw new AdminCallError(rpc, error);
  }
  if (answer.error !== null && answer.error !== undefined) throw new AdminCallError(rpc, answer.error);
  return answer.data;
}

export async function isAdmin(client: SupabaseClient): Promise<boolean> {
  return (await call(client, ADMIN_RPC.isAdmin)) === true;
}

export async function fetchQueue(client: SupabaseClient): Promise<QueueItem[]> {
  return list(await call(client, ADMIN_RPC.queue)).flatMap(queueItem);
}

export async function fetchResearchNotes(
  client: SupabaseClient,
  args: { kind: ResearchNoteKind | null; country: string | null; limit: number; offset: number },
): Promise<ResearchPage> {
  return researchPage(
    await call(client, ADMIN_RPC.researchNotes, {
      p_kind: args.kind,
      p_country: args.country,
      p_limit: args.limit,
      p_offset: args.offset,
    }),
  );
}

export async function fetchPlace(client: SupabaseClient, kind: PlaceKind, id: string): Promise<AdminPlace> {
  return adminPlace(await call(client, ADMIN_RPC.place, { p_kind: SERVER_KIND[kind], p_id: id }));
}

export async function searchPlaces(
  client: SupabaseClient,
  args: { query: string | null; kind: PlaceKind | null; statuses: string[] | null; limit: number },
): Promise<PlaceHit[]> {
  const data = await call(client, ADMIN_RPC.searchPlaces, {
    p_query: args.query,
    p_kind: args.kind === null ? null : SERVER_KIND[args.kind],
    p_statuses: args.statuses,
    p_limit: args.limit,
  });
  return list(data).flatMap(placeHit);
}

export async function fetchDivers(
  client: SupabaseClient,
  args: { filter: string; query: string | null; limit: number; offset: number },
): Promise<DiverPage> {
  const root =
    asObject(
      await call(client, ADMIN_RPC.divers, {
        p_filter: args.filter,
        p_query: args.query,
        p_limit: args.limit,
        p_offset: args.offset,
      }),
    ) ?? {};
  return {
    total: num(root.total),
    trusted: num(root.trusted),
    suspended: num(root.suspended),
    threshold: num(root.threshold),
    items: list(root.items).map(diverOf),
  };
}

export async function fetchDiver(client: SupabaseClient, userId: string): Promise<AdminDiverDetail> {
  const row = asObject(await call(client, ADMIN_RPC.diver, { p_user: userId })) ?? {};
  const places = list(row.places).flatMap(diverPlace);
  const edits = list(row.edits).flatMap(diverSuggestion);
  const reviews = list(row.reviews).flatMap(diverReview);
  return {
    ...diverOf(row),
    places,
    placesTotal: typeof row.places_total === 'number' ? Math.max(num(row.places_total), places.length) : places.length,
    edits,
    editsTotal: typeof row.edits_total === 'number' ? Math.max(num(row.edits_total), edits.length) : edits.length,
    reviews,
    reviewsTotal: typeof row.reviews_total === 'number' ? Math.max(num(row.reviews_total), reviews.length) : reviews.length,
  };
}

export async function approvePlace(client: SupabaseClient, kind: PlaceKind, id: string): Promise<void> {
  await call(client, ADMIN_RPC.approve, { p_kind: SERVER_KIND[kind], p_id: id });
}

export async function rejectPlace(client: SupabaseClient, kind: PlaceKind, id: string, note: string | null): Promise<void> {
  await call(client, ADMIN_RPC.reject, { p_kind: SERVER_KIND[kind], p_id: id, p_note: note });
}

/** How many earlier merges went along: places merged into this one before, which now point at the survivor. */
export async function mergePlace(client: SupabaseClient, kind: PlaceKind, id: string, into: string): Promise<number> {
  return num(await call(client, ADMIN_RPC.merge, { p_kind: SERVER_KIND[kind], p_id: id, p_into: into }));
}

/** `fields` null applies the diver's own; an object applies the admin's. */
export async function applyEdit(
  client: SupabaseClient,
  kind: PlaceKind,
  editId: string,
  fields: Record<string, unknown> | null,
): Promise<void> {
  await call(client, ADMIN_RPC.applyEdit, { p_kind: SERVER_KIND[kind], p_edit_id: editId, p_fields: fields });
}

export async function rejectEdit(client: SupabaseClient, kind: PlaceKind, editId: string): Promise<void> {
  await call(client, ADMIN_RPC.rejectEdit, { p_kind: SERVER_KIND[kind], p_edit_id: editId });
}

/** `closeNote` is the id of a research note the save also closes. */
export async function editPlace(
  client: SupabaseClient,
  kind: PlaceKind,
  id: string,
  fields: Record<string, unknown>,
  closeNote?: string,
): Promise<void> {
  await call(client, ADMIN_RPC.edit, {
    p_kind: SERVER_KIND[kind],
    p_id: id,
    p_fields: fields,
    p_close_note: closeNote ?? null,
  });
}

export async function hidePlace(client: SupabaseClient, kind: PlaceKind, id: string, closeNote?: string): Promise<void> {
  await call(client, ADMIN_RPC.hide, { p_kind: SERVER_KIND[kind], p_id: id, p_close_note: closeNote ?? null });
}

export async function unhidePlace(client: SupabaseClient, kind: PlaceKind, id: string): Promise<void> {
  await call(client, ADMIN_RPC.unhide, { p_kind: SERVER_KIND[kind], p_id: id });
}

export async function closeReport(client: SupabaseClient, id: string, outcome: 'acted' | 'dismissed'): Promise<void> {
  await call(client, ADMIN_RPC.closeReport, { p_id: id, p_outcome: outcome });
}

export async function suspendDiver(client: SupabaseClient, userId: string, note: string | null): Promise<SuspendResult> {
  const root = asObject(await call(client, ADMIN_RPC.suspend, { p_user: userId, p_note: note })) ?? {};
  return { places: num(root.places), suggestions: num(root.suggestions), reports: num(root.reports) };
}

export async function reinstateDiver(client: SupabaseClient, userId: string): Promise<void> {
  await call(client, ADMIN_RPC.reinstate, { p_user: userId });
}

export async function closeResearchNote(client: SupabaseClient, id: string): Promise<void> {
  await call(client, ADMIN_RPC.closeNote, { p_id: id });
}

export async function setTrust(client: SupabaseClient, userId: string, trust: DiverTrust | null): Promise<void> {
  await call(client, ADMIN_RPC.setTrust, { p_user: userId, p_trust: trust });
}

export async function setDiverNote(client: SupabaseClient, userId: string, note: string | null): Promise<void> {
  await call(client, ADMIN_RPC.setDiverNote, { p_user: userId, p_note: note });
}

export async function setTrustedAfter(client: SupabaseClient, count: number): Promise<void> {
  await call(client, ADMIN_RPC.setTrustedAfter, { p_count: count });
}

export async function markResearch(client: SupabaseClient, siteId: string): Promise<void> {
  await call(client, ADMIN_RPC.markResearch, { p_site: siteId });
}

export async function unmarkResearch(client: SupabaseClient, siteId: string): Promise<void> {
  await call(client, ADMIN_RPC.unmarkResearch, { p_site: siteId });
}

/**
 * The words stay and the item leaves *Waiting* (#147). `words` are the ones the admin looked at: the
 * server keeps only those, and answers words saved since as a change (`changed`).
 */
export async function keepName(client: SupabaseClient, userId: string, which: NameWhich, words: string): Promise<void> {
  await call(client, ADMIN_RPC.keepName, { p_user: userId, p_which: which, p_words: words });
}

/** The account has no name then (#147). `words` are the name the admin was asked about, as `keepName`'s. */
export async function removeName(client: SupabaseClient, userId: string, words: string): Promise<void> {
  await call(client, ADMIN_RPC.removeName, { p_user: userId, p_words: words });
}

/** A made-up username in place of `words`, the one the admin was asked about (#147); answers it. */
export async function newUsername(client: SupabaseClient, userId: string, words: string): Promise<string | null> {
  return str(await call(client, ADMIN_RPC.newUsername, { p_user: userId, p_words: words }));
}

/** One review with everything the admin decides by (#43). An answer without a review in it is one that is gone. */
export async function fetchReview(client: SupabaseClient, id: string): Promise<AdminReview> {
  const root = asObject(await call(client, ADMIN_RPC.review, { p_id: id })) ?? {};
  const review = reviewOf(root.review);
  if (review === null) throw new AdminCallError(ADMIN_RPC.review, { code: 'P0002' });
  const place = asObject(root.place) ?? {};
  const writer = asObject(root.writer);
  const userId = writer === null ? null : str(writer.user_id);
  return {
    review,
    since: str(root.since),
    heldBy: root.held_by === 'again' ? 'again' : root.held_by === 'word' ? 'word' : null,
    place: { name: str(place.name), status: str(place.status) },
    writer:
      writer === null || userId === null
        ? null
        : {
            userId,
            username: str(writer.username),
            email: str(writer.email),
            suspendedAt: str(writer.suspended_at),
            reviews: num(writer.reviews),
            hidden: num(writer.hidden),
          },
    reports: list(root.reports).flatMap((row) => {
      const reportId = str(row.id);
      return reportId === null
        ? []
        : [
            {
              id: reportId,
              reason: str(row.reason),
              note: str(row.note),
              createdAt: str(row.created_at),
              username: str(row.username),
              email: str(row.email),
            },
          ];
    }),
  };
}

/** The reports the admin has read, as the server compares them: a diver who reports again changes theirs in place. */
const seen = (reports: readonly ReviewReport[]) => reports.map(({ id, reason, note }) => ({ id, reason, note }));

/**
 * Hidden from everybody, with the reason its writer reads; `update` hides that one alone, and answers only
 * `reports`, the ones the admin has read. `words` are the ones the admin looked at, as `keepName`'s: the
 * server answers words saved since as a change.
 */
export async function hideReview(
  client: SupabaseClient,
  id: string,
  args: { reason: string; words: string | null; update?: string; reports: readonly ReviewReport[] },
): Promise<void> {
  await call(client, ADMIN_RPC.hideReview, {
    p_id: id,
    p_reason: args.reason,
    p_words: args.words,
    p_update: args.update ?? null,
    p_reports: seen(args.reports),
  });
}

/** Public, whether a listed word held it or the admin had hidden it. `words` as `hideReview`'s. */
export async function showReview(client: SupabaseClient, id: string, words: string | null, update?: string): Promise<void> {
  await call(client, ADMIN_RPC.showReview, { p_id: id, p_words: words, p_update: update ?? null });
}

/** The review stays and `reports`, the ones the admin has read, are answered: one sent or changed meanwhile stays open. `words` as `hideReview`'s. */
export async function dismissReview(client: SupabaseClient, id: string, reports: readonly ReviewReport[], words: string | null): Promise<void> {
  await call(client, ADMIN_RPC.dismissReview, { p_id: id, p_reports: seen(reports), p_words: words });
}
