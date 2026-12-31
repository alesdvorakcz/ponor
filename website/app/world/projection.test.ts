import { describe, expect, it } from 'vitest';

import { marksPath, project, WORLD } from './projection';

const at = (longitude: number, latitude: number) => project(longitude, latitude)!.map(Math.round);

describe('where a place is on the drawn world (#181)', () => {
  it('is where the board drew it', () => {
    // The equator and Greenwich, Prague, Fiji and Hawaii, on a world 1152 wide cut in the Bering Strait.
    expect(at(0, 0)).toEqual([541, 337]);
    expect(at(14.42, 50.09)).toEqual([587, 151]);
    expect(at(177.97, -17.86)).toEqual([1110, 395]);
    expect(at(-157.8, 21.3)).toEqual([36, 267]);
  });

  it('goes round: west of the cut is on the right', () => {
    expect(project(-175, 0)![0]).toBeGreaterThan(project(175, 0)![0]);
    expect(project(-175, 0)![0]).toBeLessThanOrEqual(WORLD.width);
    expect(project(361, 0)).toEqual(project(1, 0));
  });

  it('is nowhere for a place above or below the frame', () => {
    expect([project(0, 80), project(0, -80), project(0, 90), project(0, -90)]).toEqual([null, null, null, null]);
  });
});

describe('the marks on it (#181)', () => {
  it('are points of half a pixel, each written once', () => {
    expect(marksPath([[0, 0], [0.001, 0.001], [14.42, 50.09]])).toBe('M541 337h0M587 151h0');
    expect(marksPath([[0, 80]])).toBe('');
    expect(marksPath([])).toBe('');
  });
});
