import { describe, expect, it } from 'vitest';

import { CatalogueUnavailable } from './catalogue';
import { readFound, readIndex, readNear, readPlaces } from './catalogueLists';

const REGION = '0199aa00-1111-7222-8333-0199aa00eeee';
/** A site as file 16 writes it, in its order: the places are made up. */
const row = ['0199aa00bbcc', 'Kelpstone Reef', ['Stone Gate'], 10.5, 20.25, 'XA', REGION, ['wreck', 'reef'], 17, 30.5, 'verified', 'sensitive'];
const nothing = ['0199aa00bbcd', null, 0, null, null, null, null, [], null, null, null, null];
const read = {
  end: '0199aa00bbcc', name: 'Kelpstone Reef', altNames: ['Stone Gate'], latitude: 10.5, longitude: 20.25, country: 'XA', regionId: REGION,
  siteTypes: ['wreck', 'reef'], minDepthM: 17, maxDepthM: 30.5, research: 'verified', notice: 'sensitive',
};
const readNothing = {
  end: '0199aa00bbcd', name: null, altNames: [], latitude: null, longitude: null, country: null, regionId: null, siteTypes: [], minDepthM: null,
  maxDepthM: null, research: null, notice: null,
};

describe('the short list of places (#181)', () => {
  it('is read in the order file 16 writes it', () => {
    expect(readPlaces({ sites: [row, nothing], centres: [['0199aa00bbce', 'A made-up centre', 1, 2, 'XA']] })).toEqual([read, readNothing]);
  });

  it('leaves a damaged row out and keeps the rest', () => {
    const half: unknown[] = [...row];
    half[4] = null;
    expect(readPlaces({ sites: ['nonsense', null, [], ['not an end', 'X'], row, half], centres: [] })).toEqual([read, { ...read, latitude: null, longitude: null }]);
    expect(readPlaces({ sites: [['0199aa00bbcc', 'X', [1, 'Y', null], 'a', 2, 7, {}, 'reef', '3', NaN, 5]] })).toEqual([
      { ...readNothing, end: '0199aa00bbcc', name: 'X', altNames: ['Y'] },
    ]);
  });

  it.each([null, 'nothing', [], {}, { sites: 'none' }])('does not take %j for a list', (answer) => {
    expect(() => readPlaces(answer)).toThrow(CatalogueUnavailable);
    expect(() => readFound(answer)).toThrow(CatalogueUnavailable);
  });
});

describe('the figures (#181)', () => {
  const index = {
    sites: 12, confirmed: 7, centres: 5,
    countries: [{ country: 'XA', sites: 9, confirmed: 7, centres: 1 }, { country: 'XB', sites: 0, confirmed: 0, centres: 4 }, { country: 'XC', sites: 2, confirmed: 0, centres: 0 }],
    regions: [{ id: REGION, name: 'Long Bay', sites: 9 }],
  };

  it('are of every region, and of every country with a site', () => {
    expect(readIndex(index)).toEqual({
      sites: 12, confirmed: 7,
      regions: [{ id: REGION, name: 'Long Bay', sites: 9 }],
      countries: [{ code: 'XA', sites: 9, confirmed: 7 }, { code: 'XC', sites: 2, confirmed: 0 }],
      centres: [{ code: 'XA', centres: 1 }, { code: 'XB', centres: 4 }],
    });
  });

  it('leave out a region without a name or a site, and a country without a code', () => {
    const { regions, countries } = readIndex({ ...index, regions: [{ id: REGION, name: null, sites: 3 }, { id: REGION, name: 'Empty', sites: 0 }, 7], countries: [{ country: null, sites: 3 }, null] });
    expect([regions, countries]).toEqual([[], []]);
  });

  it.each([null, [], { sites: 3 }, { ...index, sites: 'many' }, { ...index, regions: null }])('are not told from %j', (answer) => {
    expect(() => readIndex(answer)).toThrow(CatalogueUnavailable);
  });
});

describe('what a search found (#181)', () => {
  it('is the sites, and whether there were more places than the server gives', () => {
    expect(readFound({ total: 2, sites: [row, nothing], centres: [] })).toEqual({ sites: [read, readNothing], centres: [], more: false });
    expect(readFound({ total: 101, sites: [row], centres: [] })).toEqual({ sites: [read], centres: [], more: true });
    const centre = { end: '0199aa00bbce', name: 'A made-up centre', latitude: 1, longitude: 2, country: 'XA' };
    expect(readFound({ total: 1, sites: [], centres: [['0199aa00bbce', 'A made-up centre', 1, 2, 'XA', ['air']], ['not an end']] }).centres).toEqual([{ ...centre, services: ['air'] }]);
    // As the server answered before it said what a centre offers.
    expect(readFound({ total: 1, sites: [], centres: [['0199aa00bbce', 'A made-up centre', 1, 2, 'XA']] }).centres).toEqual([{ ...centre, services: [] }]);
  });

  it('takes nothing from a whole row but what a list shows', () => {
    const whole = {
      id: '0199aa00-1111-7222-8333-0199aa00bbcc', name: 'Kelpstone Reef', alt_names: ['Stone Gate'], latitude: 10.5, longitude: 20.25, country: 'XA',
      region_id: REGION, site_types: ['wreck', 'reef'], min_depth_m: 17, max_depth_m: 30.5, research: 'verified', notice: 'sensitive',
      status: 'active', deleted_at: null, created_by: 'somebody', approved_via: 'trust', rejection_note: 'secret',
    };
    expect(readNear([whole])).toEqual([read]);
    expect(JSON.stringify(readNear([whole]))).not.toMatch(/somebody|trust|secret/);
  });

  it('never shows a near name that is not public, whatever the server sends', () => {
    const whole = { id: '0199aa00-1111-7222-8333-0199aa00bbcc', name: 'X', status: 'active', deleted_at: null };
    for (const more of [{ status: 'hidden' }, { status: 'merged' }, { status: 'pending' }, { status: undefined }, { deleted_at: '2026-12-01' }]) expect(readNear([{ ...whole, ...more }])).toEqual([]);
    expect(readNear([null, 'x', { ...whole, id: 'short' }])).toEqual([]);
    expect(() => readNear({})).toThrow(CatalogueUnavailable);
  });
});
