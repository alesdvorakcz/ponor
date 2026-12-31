import { describe, expect, it } from 'vitest';

import { cameraIn } from './cameraIn';

describe('where an address says a map is (#181)', () => {
  it('is its zoom, latitude and longitude', () => {
    expect(cameraIn('#6.6/27.3/-34.1')).toEqual({ center: [-34.1, 27.3], zoom: 6.6 });
    expect(cameraIn('#0/0/0')).toEqual({ center: [0, 0], zoom: 0 });
  });

  it('is nowhere when it says nothing, something else, or a place that is not on Earth', () => {
    for (const hash of ['', '#', '#sources', '#6/27', '#6.6/95/10', '#6.6/27.3/abc', '#./././', '#-1/10/10', '#40/10/10']) expect(cameraIn(hash)).toBeNull();
  });
});
