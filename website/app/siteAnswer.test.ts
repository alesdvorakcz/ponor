import { describe, expect, it } from 'vitest';

import { CatalogueUnavailable } from './catalogue';
import { readSiteAnswer } from './siteAnswer';

const id = '0199aa00-1111-7222-8333-0199aa00bbcc';

/** What `website_site` (file 16) answers about a site that has everything. The place is made up. */
const active = {
  state: 'active',
  site: {
    id, name: 'Kelpstone Reef', country: 'XA', latitude: 10.5, longitude: 20.25, salinity: 'salt', water_body: 'ocean', entry: ['boat'],
    min_depth_m: 17, max_depth_m: 30, altitude_m: 0, site_types: ['wreck', 'reef'], suitable_for: 'advanced', alt_names: ['Stone Gate'],
    description: 'A made-up reef.', wreck_name: 'Made Up', wreck_sunk_year: 1941, research: 'verified', notice: 'sensitive', source: 'osm',
    pictures: [{ file: 'kelpstone-1a2b3c4d.webp' }],
    updated_at: '2026-12-20T10:00:00.000Z',
  },
  region: { id: '0199aa00-1111-7222-8333-0199aa00eeee', name: 'Long Bay' },
  details: { site_id: id, history: { text: 'Made up.', sources: [1] }, sources: [{ n: 1, title: 'A made-up book' }], researched_at: '2026-12-01' },
  near: [
    { end: '0199aa00bbcd', name: 'Škola', site_types: ['wall'], min_depth_m: 5, max_depth_m: 18.5, research: 'verified', notice: null, latitude: 10.51, longitude: 20.25, distance_km: 1.11 },
  ],
};
const bare = Object.fromEntries(Object.keys(active.site).map((key) => [key, null]));

describe('what the server answers about a site (#181)', () => {
  it('is a site with everything about it', () => {
    const answer = readSiteAnswer(active);
    expect(answer).toMatchObject({
      kind: 'site',
      site: {
        id, name: 'Kelpstone Reef', country: 'XA', latitude: 10.5, longitude: 20.25, salinity: 'salt', waterBody: 'ocean', entry: ['boat'],
        minDepthM: 17, maxDepthM: 30, altitudeM: 0, siteTypes: ['wreck', 'reef'], suitableFor: 'advanced', altNames: ['Stone Gate'],
        description: 'A made-up reef.', wreckName: 'Made Up', wreckSunkYear: 1941, research: 'verified', notice: 'sensitive', source: 'osm',
        pictures: [{ file: 'kelpstone-1a2b3c4d.webp' }],
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
      region: { id: '0199aa00-1111-7222-8333-0199aa00eeee', name: 'Long Bay' },
      near: [{ end: '0199aa00bbcd', name: 'Škola', siteTypes: ['wall'], minDepthM: 5, maxDepthM: 18.5, research: 'verified', notice: null, latitude: 10.51, longitude: 20.25, distanceKm: 1.11 }],
    });
    // The app's own reader of the research, so a document it does not know is read as the app reads it.
    expect(answer.kind === 'site' && answer.details?.history?.text).toBe('Made up.');
    expect(answer.kind === 'site' && answer.details?.researchedAt).toBe('2026-12-01');
  });

  it('is a site with nothing but its id', () => {
    const answer = readSiteAnswer({ state: 'active', site: { ...bare, id }, region: null, details: null, near: [] });
    expect(answer).toMatchObject({
      kind: 'site',
      site: { id, name: null, latitude: null, entry: [], siteTypes: [], altNames: [], minDepthM: null, research: null },
      region: null,
      details: null,
      near: [],
    });
  });

  it('is merged, gone, or nobody’s', () => {
    expect(readSiteAnswer({ state: 'merged', end: '0199aa00bbcd', name: 'Škola' })).toEqual({ kind: 'merged', end: '0199aa00bbcd', name: 'Škola' });
    expect(readSiteAnswer({ state: 'merged', end: '0199aa00bbcd', name: null })).toEqual({ kind: 'merged', end: '0199aa00bbcd', name: null });
    expect(readSiteAnswer({ state: 'gone' })).toEqual({ kind: 'gone' });
    expect(readSiteAnswer(null)).toEqual({ kind: 'none' });
  });

  it.each([
    ['a sentence', 'broken'],
    ['a list', []],
    ['an unknown state', { state: 'resting' }],
    ['no state', {}],
    ['an active site without an id', { ...active, site: { ...active.site, id: null } }],
    ['an active answer without a site', { state: 'active' }],
    ['a survivor without an end', { state: 'merged', name: 'Škola' }],
    ['a survivor with an end that is none', { state: 'merged', end: '../app', name: 'Škola' }],
  ])('refuses %s: a page is kept, and this would be a wrong one', (_what, value) => {
    expect(() => readSiteAnswer(value)).toThrow(CatalogueUnavailable);
  });

  it('leaves out what is damaged and keeps the rest', () => {
    const answer = readSiteAnswer({
      ...active,
      site: { ...active.site, latitude: '10.5', min_depth_m: 'deep', site_types: ['wreck', 7, null], entry: 'boat', name: 12, alt_names: null },
      region: { id: 5 },
      details: 'damaged',
      near: [{ name: 'No end' }, { ...active.near[0], end: 'JAVASCRIPT:1' }, null, 'x', active.near[0]],
    });
    expect(answer).toMatchObject({
      kind: 'site',
      site: { name: null, latitude: null, longitude: null, minDepthM: null, maxDepthM: 30, siteTypes: ['wreck'], entry: [], altNames: [] },
      region: null,
      details: null,
    });
    expect(answer.kind === 'site' && answer.near.map((place) => place.end)).toEqual(['0199aa00bbcd']);
  });
});
