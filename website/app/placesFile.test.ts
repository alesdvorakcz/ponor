import { describe, expect, it } from 'vitest';

import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { lineOfRow, placesFile } from './placesFile';
import { placesFileOf } from './placesFileMade';

const REGION = { id: '0199aa00-1111-7222-8333-0199aa00eeee', name: 'Long Bay', sites: 2 };
const index: CatalogueIndex = {
  sites: 3, confirmed: 1, regions: [REGION, { id: 'x', name: 'Чёрное море', sites: 1 }], countries: [{ code: 'EG', sites: 2, confirmed: 1 }], centres: [],
};
const site = (more: Partial<ListedSite>): ListedSite => ({
  end: '0199aa00bbcc', name: 'Kelpstone Reef', altNames: [], latitude: 10.5, longitude: 20.25, country: 'EG', regionId: REGION.id, siteTypes: ['reef', 'wall'], minDepthM: 5,
  maxDepthM: 18.5, research: 'verified', notice: null, ...more,
});

describe('the one file of every site (#181)', () => {
  const sites = [
    site({}),
    site({ end: '0199aa00bbcd', name: null, altNames: ['Stone Gate'], siteTypes: [], minDepthM: null, maxDepthM: 30, research: 'unclear', regionId: null }),
    site({ end: '0199aa00bbce', name: 'Škola', latitude: null, longitude: null, country: null, siteTypes: ['wreck'], minDepthM: null, maxDepthM: null, research: null, notice: 'prohibited' }),
  ];
  const file = placesFileOf(index, sites);

  it('has the words of each, ready to be shown', () => {
    expect(file.sites.map((row) => lineOfRow(file, row))).toEqual([
      { path: '/site/kelpstone-reef-0199aa00bbcc', name: 'Kelpstone Reef', about: 'Reef, wall · Long Bay, Egypt', depth: '5–18.5 m', end: null },
      { path: '/site/0199aa00bbcd', name: 'Unnamed site', about: 'Egypt · unconfirmed', depth: 'to 30 m', end: null },
      { path: '/site/skola-0199aa00bbce', name: 'Škola', about: 'Wreck · Long Bay · diving prohibited', depth: null, end: null },
    ]);
  });

  it('has where each is, what else it is called, and whether anybody confirmed it', () => {
    expect(file.sites.map(([, , others, latitude, longitude, confirmed]) => [others, latitude, longitude, confirmed])).toEqual([
      [0, 10.5, 20.25, 1], [['Stone Gate'], 10.5, 20.25, 0], [0, null, null, 0],
    ]);
  });

  it('has the regions and the countries with the way to each', () => {
    expect(file.regions).toEqual([['Long Bay', '/region/long-bay', 2], ['Чёрное море', null, 1]]);
    expect(file.countries).toEqual([['Egypt', '/country/egypt', 2]]);
    expect(file.kinds).toEqual({ reef: 'Reef', wall: 'Wall', wreck: 'Wreck' });
  });

  it('says no more of an id than an address does', () => {
    expect(JSON.stringify(file)).not.toContain(REGION.id);
  });

  it('is told from anything else by whoever reads it', () => {
    expect(placesFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
    for (const other of [null, 'x', [], {}, { sites: [] }, { ...file, sites: 'none' }]) expect(() => placesFile(other)).toThrow();
  });
});
