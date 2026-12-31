/** The made-up answers of `website_centre` (file 16), by the end of a centre's id. */
export const CENTRE_ENDS = { full: '0000000001a1', bare: '0000000001a2', merged: '0000000001d1', gone: '0000000001d2' } as const;

const idOf = (end: string): string => `18100000-0000-4000-8000-${end}`;
const nothing = {
  name: null, country: null, latitude: null, longitude: null, website: null, address: null, phone: null, email: null, opening_hours: null, services: [],
  agencies: [], description: null, source: null, updated_at: '2026-12-20T10:00:00.000Z',
};
const near = (end: string, name: string, more: object = {}) => ({
  end, name, site_types: [], min_depth_m: null, max_depth_m: null, research: 'verified', notice: null, latitude: 20.01, longitude: 38.01, distance_km: 0.28, ...more,
});

/** What `website_site` says of the centres that go to a site: two of twelve. */
export const GO_THERE = {
  total: 12,
  nearest: [
    { end: CENTRE_ENDS.full, name: 'Kelp Divers', services: ['courses'], agencies: ['padi', 'other'], distance_km: 0.28 },
    { end: CENTRE_ENDS.bare, name: 'Bare Divers', services: [], agencies: [], distance_km: null },
  ],
};

export const centreAnswers: Record<string, unknown> = {
  [CENTRE_ENDS.full]: {
    state: 'active',
    centre: {
      ...nothing, id: idOf(CENTRE_ENDS.full), name: 'Kelp Divers', country: 'EG', latitude: 20, longitude: 38, website: 'https://kelp.example/', address: '1 Made Up Street',
      phone: '+20 122 000 0000', email: 'dive@kelp.example', opening_hours: 'Mo-Su 08:00-17:00', services: ['courses', 'rental'], agencies: ['padi'], source: 'osm',
    },
    goes: [near('aa0000000001', 'Kelp Stone 001', { site_types: ['wreck'], min_depth_m: 5, max_depth_m: 20 }), near('aa0000000002', 'Kelp Stone 002', { distance_km: 9.4 })],
    near: [near('aa0000000003', 'Kelp Stone 003')],
  },
  [CENTRE_ENDS.bare]: {
    state: 'active',
    centre: { ...nothing, id: idOf(CENTRE_ENDS.bare), name: 'Bare Divers', country: 'EG', latitude: 20, longitude: 38, source: 'osm' },
    goes: [],
    near: [near('aa0000000002', 'Kelp Stone 002')],
  },
  [CENTRE_ENDS.merged]: { state: 'merged', end: CENTRE_ENDS.full, name: 'Kelp Divers' },
  [CENTRE_ENDS.gone]: { state: 'gone' },
};

/** What `website_centre` says of a centre of a list, so that a row's address opens. */
export const centreOfList = (centre: { end: string; name: string; at: readonly number[]; country: string } | undefined): object | null =>
  centre === undefined
    ? null
    : { state: 'active', centre: { ...nothing, id: idOf(centre.end), name: centre.name, country: centre.country, latitude: centre.at[0], longitude: centre.at[1] }, goes: [], near: [] };
