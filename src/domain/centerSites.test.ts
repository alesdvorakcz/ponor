import { centerSiteRows } from './centerSites';
import { dive } from './diveFixture';

/** A centre in Dahab that goes to the sites named. */
const centre = (siteIds: string[], over: { latitude?: number | null; longitude?: number | null } = {}) => ({
  latitude: 28.5,
  longitude: 34.5,
  siteIds,
  ...over,
});
/** A site so many hundredths of a degree north of the centre: about 1.1 km each. */
const site = (id: string, north: number | null, name: string = id) => ({
  id,
  name,
  latitude: north === null ? null : 28.5 + north / 100,
  longitude: north === null ? null : 34.5,
});
const ids = (rows: readonly { site: { id: string } }[]) => rows.map((row) => row.site.id);

describe('centerSiteRows', () => {
  it('has the sites the centre goes to and no others, the nearest first', () => {
    const sites = [site('far', 30), site('elsewhere', 1), site('near', 2), site('middle', 10)];
    const rows = centerSiteRows(centre(['far', 'middle', 'near']), sites, []);
    expect(ids(rows)).toEqual(['near', 'middle', 'far']);
    expect(rows[0]?.km).toBeCloseTo(2.22, 1);
  });

  it('puts the sites the diver has dived first, the nearest of them leading', () => {
    const sites = [site('near', 2), site('dived far', 40), site('dived near', 20), site('middle', 10)];
    const dives = [dive({ siteId: 'dived far' }), dive({ siteId: 'dived near' }), dive({ siteId: 'dived far' })];
    const rows = centerSiteRows(centre(['near', 'dived far', 'dived near', 'middle']), sites, dives);
    expect(rows.map((row) => [row.site.id, row.dives])).toEqual([
      ['dived near', 1],
      ['dived far', 2],
      ['near', 0],
      ['middle', 0],
    ]);
  });

  it('counts every dive at the site, whichever centre it was with, and one that only names it', () => {
    const dives = [
      dive({ siteId: 'reef', centerId: 'another' }),
      dive({ siteId: 'reef' }),
      dive({ siteId: null, siteName: 'REEF' }),
      dive({ siteId: 'elsewhere', siteName: 'reef' }),
    ];
    expect(centerSiteRows(centre(['reef']), [site('reef', 1)], dives)[0]?.dives).toBe(3);
  });

  it('leaves out an id this device does not hold', () => {
    expect(ids(centerSiteRows(centre(['gone', 'reef', 'gone too']), [site('reef', 1)], []))).toEqual(['reef']);
  });

  it('draws a site named twice once', () => {
    expect(ids(centerSiteRows(centre(['reef', 'reef']), [site('reef', 1)], []))).toEqual(['reef']);
  });

  it('stands by name where there is no distance: a centre, or a site, without a position', () => {
    const sites = [site('c', null, 'Železná'), site('a', 1, 'Zebra'), site('b', 2, 'apple')];
    const nowhere = centerSiteRows(centre(['a', 'b', 'c'], { latitude: null, longitude: null }), sites, []);
    expect(nowhere.map((row) => [row.site.name, row.km])).toEqual([['apple', null], ['Zebra', null], ['Železná', null]]);
    // Beside sites with a distance, the one without comes last.
    expect(ids(centerSiteRows(centre(['a', 'b', 'c']), sites, []))).toEqual(['a', 'b', 'c']);
  });

  it('gives the same order whatever order the sites come in', () => {
    const sites = [site('one', 5, 'Same'), site('two', 5, 'Same'), site('three', 5, 'Same')];
    const list = centre(['one', 'two', 'three']);
    const order = ids(centerSiteRows(list, sites, []));
    expect(ids(centerSiteRows(list, [...sites].reverse(), []))).toEqual(order);
  });

  it('is empty for a centre whose sites nobody knows', () => {
    expect(centerSiteRows(centre([]), [site('reef', 1)], [])).toEqual([]);
  });
});
