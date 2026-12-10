import type { AdminPlace, QueueItem } from '../../cloud/admin';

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
