import type {
  AdminDiverDetail,
  AdminPlace,
  AdminReview,
  DiverPage,
  DiverPlace,
  DiverReview,
  DiverSuggestion,
  PlaceHit,
  QueueItem,
  ResearchNote,
  ResearchPage,
} from '../../cloud/admin';
import type { Review } from '../../cloud/reviews';

/** Test fixtures for the admin panes: invented places, divers and addresses only. */

export const SITE_ID = '0192f3c0-1111-7000-8000-000000000001';
export const OTHER_ID = '0192f3c0-2222-7000-8000-000000000002';
export const PUBLIC_ID = '0192f3c0-3333-7000-8000-000000000003';
export const REVIEW_ID = '0192f3c0-4444-7000-8000-000000000004';
export const EDIT_ID = '0192f3c0-5555-7000-8000-000000000005';

export const HOUR = 3_600_000;
export const agoIso = (ms: number): string => new Date(Date.now() - ms).toISOString();

export function aPlace(over: Partial<AdminPlace> = {}): AdminPlace {
  return {
    kind: 'site',
    id: SITE_ID,
    fields: {
      name: 'Rt Example',
      country: 'HR',
      water_body: 'ocean',
      entry: ['boat'],
      site_types: ['wall', 'reef'],
      max_depth_m: 32,
      latitude: 43.0571,
      longitude: 16.2318,
      description: 'A wall on the south-west point.',
    },
    status: 'pending',
    mergedInto: null,
    mergedIntoName: null,
    approvedAt: null,
    approvedVia: null,
    rejectedAt: null,
    rejectionNote: null,
    createdBy: 'user-1',
    creatorEmail: 'ana@example.com',
    creatorUsername: null,
    createdAt: agoIso(72 * HOUR),
    dives: 1,
    openSuggestions: 0,
    openReports: 0,
    nearby: [
      { id: REVIEW_ID, name: 'Other Cape', status: 'pending', distanceM: 120, position: { latitude: 43.058, longitude: 16.233 } },
      { id: PUBLIC_ID, name: 'Public Wall', status: 'active', distanceM: 380, position: { latitude: 43.06, longitude: 16.24 } },
    ],
    mergedHere: [],
    notes: [],
    facts: [],
    researchRequestedAt: null,
    ...over,
  };
}

export function aQueueItem(over: Partial<QueueItem> = {}): QueueItem {
  return {
    item: 'place',
    kind: 'site',
    placeId: SITE_ID,
    editId: null,
    name: 'Rt Example',
    diver: null,
    diverEmail: 'ana@example.com',
    diverUsername: null,
    diverName: null,
    which: null,
    approvals: 0,
    createdAt: agoIso(72 * HOUR),
    rejectedAt: null,
    rejectionNote: null,
    nearby: [],
    origin: null,
    note: null,
    proposed: null,
    current: null,
    reason: null,
    flagged: false,
    position: { latitude: 43.0571, longitude: 16.2318 },
    researchRequestedAt: null,
    placeStatus: null,
    ...over,
  };
}

export const NOTE_ID = '0192f3c0-6666-7000-8000-000000000006';
export const OTHER_NOTE_ID = '0192f3c0-7777-7000-8000-000000000007';
export const IDENTITY_NOTE_ID = '0192f3c0-8888-7000-8000-000000000008';

export function aResearchNote(over: Partial<ResearchNote> = {}): ResearchNote {
  return {
    id: NOTE_ID,
    kind: 'position',
    note: 'The pin sits on the harbour wall; a club page puts the wreck 400 m north-east.',
    researchedAt: '2026-12-05T09:00:00Z',
    siteId: SITE_ID,
    name: 'Rt Example',
    country: 'HR',
    position: { latitude: 43.0571, longitude: 16.2318 },
    ...over,
  };
}

export function aResearchPage(over: Partial<ResearchPage> = {}): ResearchPage {
  return {
    total: 1,
    byKind: { name: 41, position: 26, conflict: 327, unconfirmed: 728 },
    byCountry: [
      { country: 'HR', n: 900 },
      { country: 'GR', n: 222 },
    ],
    items: [aResearchNote()],
    ...over,
  };
}

export function aPlaceHit(over: Partial<PlaceHit> = {}): PlaceHit {
  return {
    kind: 'site',
    id: SITE_ID,
    name: 'Rt Example',
    status: 'active',
    country: 'HR',
    position: { latitude: 43.0571, longitude: 16.2318 },
    dives: 14,
    creatorEmail: 'ana@example.com',
    creatorUsername: null,
    createdAt: '2026-12-02T10:00:00.000Z',
    mergedIntoName: null,
    ...over,
  };
}

export const DIVER_ID = '0192f3c0-9999-7000-8000-000000000009';
export const OTHER_DIVER_ID = '0192f3c0-aaaa-7000-8000-00000000000a';

export function aDiverPlace(over: Partial<DiverPlace> = {}): DiverPlace {
  return {
    kind: 'site',
    id: PUBLIC_ID,
    name: 'Stončica',
    status: 'active',
    country: 'HR',
    dives: 14,
    createdAt: '2026-12-02T10:00:00.000Z',
    mergedIntoName: null,
    ...over,
  };
}

export function aDiverSuggestion(over: Partial<DiverSuggestion> = {}): DiverSuggestion {
  return {
    placeKind: 'site',
    id: EDIT_ID,
    placeId: PUBLIC_ID,
    placeName: 'Stončica',
    placeStatus: 'active',
    status: 'open',
    fields: ['max_depth_m'],
    createdAt: '2026-12-06T10:00:00.000Z',
    ...over,
  };
}

export function aDiver(over: Partial<AdminDiverDetail> = {}): AdminDiverDetail {
  return {
    userId: DIVER_ID,
    email: 'ana.marin@example.com',
    createdAt: '2026-10-14T09:00:00Z',
    approved: 2,
    published: 2,
    inReview: 1,
    notAdded: 0,
    suggestions: 4,
    suggestionsApplied: 3,
    suggestionsOpen: 1,
    reports: 1,
    trust: null,
    trusted: false,
    suspendedAt: null,
    note: null,
    username: null,
    name: null,
    nameFlaggedAt: null,
    usernameFlaggedAt: null,
    places: [],
    placesTotal: 0,
    edits: [],
    editsTotal: 0,
    reviews: [],
    reviewsTotal: 0,
    ...over,
  };
}

export function aDiverPage(over: Partial<DiverPage> = {}): DiverPage {
  return { total: 214, trusted: 9, suspended: 1, threshold: 3, items: [aDiver()], ...over };
}

/** #43: a review of a site, as its writer and the admin are told of it. */
export function aReview(over: Partial<Review> = {}): Review {
  return {
    id: EDIT_ID,
    name: 'Ana M.',
    username: 'ana.m',
    day: '2026-05-20',
    rating: 4,
    words: 'A fine wall, with a current on the outer side.',
    maxDepthM: 33.8,
    waterTempC: 19,
    visibility: 'high',
    visibilityM: null,
    waves: null,
    current: 2,
    surge: null,
    weather: null,
    boat: null,
    guides: null,
    safety: null,
    value: null,
    divesWith: null,
    updates: [],
    standing: { state: 'public', hiddenReason: null, editableUntil: '2026-05-27T10:00:00.000Z' },
    ...over,
  };
}

export function anAdminReview(over: Partial<AdminReview> = {}): AdminReview {
  return {
    review: aReview(),
    since: agoIso(3 * HOUR),
    heldBy: null,
    place: { name: 'Rt Example', status: 'active' },
    writer: { userId: DIVER_ID, username: 'ana.m', email: 'ana.marin@example.com', suspendedAt: null, reviews: 7, hidden: 1 },
    reports: [
      { id: NOTE_ID, reason: 'other', note: 'This is about another wreck.', createdAt: agoIso(3 * HOUR), username: 'pat.b', email: 'pat@example.net' },
    ],
    ...over,
  };
}

export function aDiverReview(over: Partial<DiverReview> = {}): DiverReview {
  return {
    placeKind: 'site',
    id: EDIT_ID,
    placeId: PUBLIC_ID,
    placeName: 'Stončica',
    day: '2026-05-20',
    rating: 4,
    words: 'A fine wall.',
    state: 'public',
    ...over,
  };
}
