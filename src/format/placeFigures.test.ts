import { setActiveLanguage } from '../i18n';
import { ALTITUDE_FROM_M, placeFigures } from './placeFigures';

const bare = { minDepthM: null, maxDepthM: null, wreckSunkYear: null, altitudeM: null, entry: [] };
const said = (site: Partial<Parameters<typeof placeFigures>[0]>, units: 'metric' | 'imperial' = 'metric') =>
  placeFigures({ ...bare, ...site }, units).map(({ label, value, unit }) => [label, value, unit]);

describe('placeFigures (#267)', () => {
  it('says the depth, the year a wreck sank and the one way in', () => {
    expect(said({ minDepthM: 16, maxDepthM: 30, wreckSunkYear: 1911, entry: ['boat'] })).toEqual([
      ['Site depth', '16–30', 'm'],
      ['Year sunk', '1911', null],
      ['Entry', 'Boat', null],
    ]);
  });

  it('says nothing of a place that has nothing', () => {
    expect(said({})).toEqual([]);
  });

  it('follows the diver’s units, with a site’s depth as its row writes it', () => {
    expect(said({ maxDepthM: 30 }, 'imperial')).toEqual([['Site depth', '98', 'ft']]);
  });

  it('leaves the way in to its tiles when there are two, or one nobody can read', () => {
    expect(said({ entry: ['boat', 'shore'] })).toEqual([]);
    expect(said({ entry: ['', 7] as never })).toEqual([]);
    expect(said({ entry: ['shore', ''] as never })).toEqual([['Entry', 'Shore', null]]);
  });

  it('says how high a mountain lake lies, and not that the sea is at nought', () => {
    expect(said({ altitudeM: ALTITUDE_FROM_M })).toEqual([['Altitude', '300', 'm']]);
    for (const low of [ALTITUDE_FROM_M - 1, 0, -400, null]) expect(said({ altitudeM: low })).toEqual([]);
  });

  it('says three at the most, the way in last', () => {
    expect(said({ maxDepthM: 40, wreckSunkYear: 1943, altitudeM: 800, entry: ['shore'] }).map(([label]) => label)).toEqual(['Site depth', 'Year sunk', 'Altitude']);
  });

  it('speaks Czech', () => {
    setActiveLanguage('cs');
    try {
      expect(said({ maxDepthM: 30, wreckSunkYear: 1911 }).map(([label]) => label)).toEqual(['Hloubka lokality', 'Rok potopení']);
    } finally {
      setActiveLanguage('en');
    }
  });
});
