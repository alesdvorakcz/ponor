import { describe, expect, it } from 'vitest';

import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { homeView } from './homePage';

const index: CatalogueIndex = {
  sites: 3742,
  confirmed: 1939,
  regions: [
    ...Array.from({ length: 13 }, (_, at) => ({ id: String(at), name: `Bay ${String.fromCharCode(77 - at)}`, sites: 5 })),
    { id: 'x', name: '東京湾', sites: 9 },
  ],
  centres: [],
  countries: [{ code: 'EG', sites: 262, confirmed: 1 }, { code: 'QQ', sites: 400, confirmed: 0 }],
};
const nowhere = { latitude: null, longitude: null, research: 'verified' } as ListedSite;

describe('what the front page says (#181)', () => {
  const view = homeView(index, [nowhere], 0);

  it('has twelve, the most sites first and those with as many by name', () => {
    expect(view.regions.map(({ name }) => name)).toEqual(['東京湾', ...'ABCDEFGHIJK'.split('').map((letter) => `Bay ${letter}`)]);
    expect(view.allRegions).toBe('All 14 regions');
  });

  it('names a region or a country without an address, and leads nowhere from it', () => {
    expect(view.regions[0]).toEqual({ name: '東京湾', path: null, count: '9' });
    expect(view.countries).toEqual([{ name: 'QQ', path: null, count: '400' }, { name: 'Egypt', path: '/country/egypt', count: '262' }]);
  });

  it('writes its figures as they are read', () => {
    expect(view.heading).toBe('3,742 dive sites in 2 countries');
    expect(view.about).toContain('For 1,939 of the sites');
  });

  it('has no world to draw when no site has a position', () => {
    expect(view.world).toBeNull();
  });

  // A page opened before a deploy asks the new server and reads the answer by the old rules: `look` was the list alone.
  it('keeps the places worth a look as a list, and says the day beside it', () => {
    const sites = ['42d4ef96207f', '08ea91775f32', '994351fc0138'].map((end) => ({ ...nowhere, end, name: end, country: null, regionId: null, minDepthM: null, maxDepthM: null, notice: null }) as ListedSite);
    const { look, day } = homeView(index, sites, 7);
    expect([Array.isArray(look), look?.map(({ places }) => places.length), day]).toEqual([true, [1, 1, 1], 7]);
  });
});
