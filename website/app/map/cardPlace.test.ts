import { describe, expect, it } from 'vitest';

import { cardPlace } from './cardPlace';

const card = { width: 290, height: 130 };
const map = { width: 800, height: 600 };

describe('where a mark’s card stands (#181)', () => {
  it('is to the right of the mark, or to the left where there is no room', () => {
    expect(cardPlace({ x: 100, y: 300 }, card, map)).toEqual({ left: 126, top: 228 });
    expect(cardPlace({ x: 700, y: 300 }, card, map)).toEqual({ left: 384, top: 228 });
  });

  it('is on the map, whatever the mark is close to', () => {
    expect(cardPlace({ x: 100, y: 5 }, card, map).top).toBe(10);
    expect(cardPlace({ x: 100, y: 598 }, card, map).top).toBe(460);
    // No room on either side.
    expect(cardPlace({ x: 200, y: 300 }, card, { width: 393, height: 600 })).toEqual({ left: 93, top: 228 });
  });
});
