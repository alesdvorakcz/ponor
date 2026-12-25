import { describe, expect, it } from 'vitest';

import { siteMapData } from './siteMapData';

const place = (more: object) => ({
  end: '0000000000b1', name: 'Shag Rock', siteTypes: [], minDepthM: null, maxDepthM: null, research: 'verified' as const, notice: null,
  latitude: 27.75, longitude: 33.9, distanceKm: 5.7, ...more,
});
const here = { name: 'SS Kelpstone', latitude: 27.8, longitude: 33.92 };

describe('what the map on a site’s page shows (#181)', () => {
  it('is the site and the places near it, the confirmed ones told from the others', () => {
    const data = siteMapData(here, [place({}), place({ end: '0000000000b2', name: 'Reef', research: null }), place({ end: '0000000000b3', name: null, research: 'unconfirmed' })]);
    expect(data?.center).toEqual([33.92, 27.8]);
    expect(data?.marks.features.map(({ properties, geometry }) => [properties, geometry.coordinates])).toEqual([
      [{ kind: 'here', name: 'SS Kelpstone', path: null }, [33.92, 27.8]],
      [{ kind: 'confirmed', name: 'Shag Rock', path: '/site/shag-rock-0000000000b1' }, [33.9, 27.75]],
      [{ kind: 'other', name: 'Reef', path: '/site/reef-0000000000b2' }, [33.9, 27.75]],
      [{ kind: 'other', name: 'Unnamed site', path: '/site/0000000000b3' }, [33.9, 27.75]],
    ]);
  });

  it('reaches as far each way as the farthest of them', () => {
    const data = siteMapData(here, [place({}), place({ latitude: 28, longitude: 33.95 })]);
    expect(data?.reach[0]).toBeCloseTo(0.03);
    expect(data?.reach[1]).toBeCloseTo(0.2);
    expect(siteMapData(here, [])?.reach).toEqual([0, 0]);
  });

  it('leaves out a place without a position, and is nothing for a site without one', () => {
    expect(siteMapData(here, [place({ latitude: null, longitude: null })])?.marks.features).toHaveLength(1);
    expect(siteMapData({ ...here, latitude: null, longitude: null }, [place({})])).toBeNull();
  });

  it('finds a neighbour across the line where a day ends', () => {
    const data = siteMapData({ ...here, longitude: 179.9 }, [place({ longitude: -179.9 })]);
    expect(data?.reach[0]).toBeCloseTo(0.2);
    expect(data?.marks.features[1]?.geometry.coordinates[0]).toBeCloseTo(180.1);
    const other = siteMapData({ ...here, longitude: -179.9 }, [place({ longitude: 179.9 })]);
    expect(other?.marks.features[1]?.geometry.coordinates[0]).toBeCloseTo(-180.1);
  });
});
