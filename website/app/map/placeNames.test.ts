import { describe, expect, it } from 'vitest';

import { placeNames } from './placeNames';

const free = { left: 0, top: 0, right: 400, bottom: 300 };
const name = (x: number, y: number, more: object = {}) => ({ x, y, radius: 5, width: 80, height: 24, ...more });

describe('where the names on a map stand (#181)', () => {
  it('stand to the right of their marks', () => {
    expect(placeNames([name(100, 100), name(100, 200)], free)).toEqual(['right', 'right']);
  });

  it('go to the left where the right is taken, by a name or a mark or the edge', () => {
    expect(placeNames([name(200, 100), name(190, 104)], free)).toEqual(['right', 'left']);
    expect(placeNames([name(200, 100), name(240, 100)], free)).toEqual(['left', 'right']);
    expect(placeNames([name(370, 100)], free)).toEqual(['left']);
  });

  it('are left out where neither side is free, the first of them named first', () => {
    expect(placeNames([name(200, 100), name(200, 120), name(200, 110, { radius: 0 })], free)).toEqual(['right', 'left', null]);
  });

  it('do not stand under the panel, nor off the map', () => {
    expect(placeNames([name(150, 100), name(60, 100)], { ...free, left: 120 })).toEqual(['right', null]);
    expect(placeNames([name(100, 5), name(100, 500)], free)).toEqual([null, null]);
  });
});
