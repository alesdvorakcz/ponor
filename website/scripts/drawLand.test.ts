import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { WORLD } from '../app/world/projection';
import { landPath } from './drawLand.mjs';

const land = (...rings: [number, number][][]) => ({ features: [{ geometry: { type: 'Polygon', coordinates: rings } }] });
const square = (west: number, south: number, size = 10): [number, number][] => [[west, south], [west + size, south], [west + size, south + size], [west, south + size], [west, south]];

describe('the outline of the land (#181)', () => {
  it('is in the projection of the marks', () => {
    expect(landPath(land(square(0, 0)))).toBe('M541 337L573 337L573 304.5L541 304.5Z');
  });

  it('keeps a lake a hole, and leaves out what is not in the frame', () => {
    expect(landPath(land(square(0, 0), square(2, 2, 5))).match(/M/g)).toHaveLength(2);
    expect(landPath(land(square(0, -84, 5)))).toBe('');
  });

  it('puts the far side of the Bering Strait on the right', () => {
    const xs = [...landPath(land(square(-179, 65, 8))).matchAll(/[ML]([\d.]+) /g)].map((match) => Number(match[1]));
    expect(Math.min(...xs)).toBeGreaterThan(WORLD.width - 60);
  });

  it('is drawn, in one path and under 40 kB', () => {
    const svg = readFileSync(new URL('../app/world/land.svg', import.meta.url), 'utf8');
    expect(svg).toContain(`viewBox="0 0 ${WORLD.width} ${WORLD.height}"`);
    expect(svg.match(/<path/g)).toHaveLength(1);
    expect(svg.length).toBeLessThan(40_000);
    expect(svg.length).toBeGreaterThan(10_000);
  });
});
