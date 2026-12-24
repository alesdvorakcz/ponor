import { carriesOtherPlace, lastDiveAt } from './logFromPlace';

const at = (latitude: number | null, longitude: number | null) => ({ latitude, longitude });

describe('where the last dive was', () => {
  it('is at its site', () => {
    expect(lastDiveAt(at(43.05, 16.18), at(43.2, 16.5))).toEqual({ latitude: 43.05, longitude: 16.18 });
  });

  it('is at its centre when it has no site, and when the site has no position', () => {
    expect(lastDiveAt(null, at(43.2, 16.5))).toEqual({ latitude: 43.2, longitude: 16.5 });
    expect(lastDiveAt(at(null, null), at(43.2, 16.5))).toEqual({ latitude: 43.2, longitude: 16.5 });
  });

  it('is unknown with neither', () => {
    expect(lastDiveAt(null, null)).toBeNull();
    expect(lastDiveAt(at(null, null), at(null, null))).toBeNull();
  });
});

describe('whether the other place carries', () => {
  // One degree along the equator is 111.19 km on this module's sphere, so these two straddle 100 km.
  it('carries it up to 100 km and leaves it out beyond', () => {
    expect(carriesOtherPlace({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.899 })).toBe(true);
    expect(carriesOtherPlace({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.9 })).toBe(false);
  });

  it('measures across the date line, not round the world', () => {
    expect(carriesOtherPlace({ latitude: 0, longitude: 179.6 }, { latitude: 0, longitude: -179.6 })).toBe(true);
  });

  it('carries it when either position is unknown', () => {
    expect(carriesOtherPlace(null, { latitude: 0, longitude: 0 })).toBe(true);
    expect(carriesOtherPlace({ latitude: 0, longitude: 0 }, null)).toBe(true);
    expect(carriesOtherPlace(null, null)).toBe(true);
  });
});
