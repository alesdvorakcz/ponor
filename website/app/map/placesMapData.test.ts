import { describe, expect, it } from 'vitest';

import type { PlaceLine } from '../placeWords';
import { placesMapData } from './placesMapData';

const site = (latitude: number | null, longitude: number | null, research: 'verified' | null = 'verified') => ({ latitude, longitude, research });
const line = (): PlaceLine => ({ path: '/site/x', name: 'X', about: null, depth: null, end: null });
const over = (...sites: ReturnType<typeof site>[]) => placesMapData(sites, line, ({ research }) => (research === 'verified' ? 1 : 0));

describe('the map beside a list (#181)', () => {
  it('has a mark for each site with a position, the confirmed ones told from the others', () => {
    expect(over(site(1.5, 2.5), site(null, null), site(3, 4, null))?.marks).toEqual([[2.5, 1.5, 1, line()], [4, 3, 0, line()]]);
  });

  it('is over all of them, with some room', () => {
    const [[west, south], [east, north]] = over(site(10, 20), site(20, 40))!.bounds;
    expect([west < 20, east > 40, south < 10, north > 20]).toEqual([true, true, true, true]);
    expect((west + east) / 2).toBeCloseTo(30);
  });

  it('goes the short way round the world', () => {
    const { bounds: [[west], [east]], marks } = over(site(-17, 179.5), site(-17.5, -179.5))!;
    expect(east - west).toBeLessThan(5);
    for (const [longitude] of marks) expect([longitude > west, longitude < east]).toEqual([true, true]);
  });

  it('shows some sea around one site alone, and never leaves the map', () => {
    const [[west, south], [east, north]] = over(site(10, 20))!.bounds;
    expect([east - west > 0.01, north - south > 0.01]).toEqual([true, true]);
    const [[, bottom], [, top]] = over(site(-89, 0), site(89, 0))!.bounds;
    expect([bottom >= -85, top <= 85]).toEqual([true, true]);
  });

  it('is nothing without a position', () => {
    expect([over(site(null, null)), over()]).toEqual([null, null]);
  });
});
