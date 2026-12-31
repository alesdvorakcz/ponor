// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

import { openMap } from './baseMap.client';
import { drawPlacesMap } from './drawPlacesMap.client';
import type { Bounds } from './placesMapData';

vi.mock('./baseMap.client', () => ({ openMap: vi.fn() }));

const WORLD: Bounds = [[-168, -55], [191, 74]];

async function opened(more: object = {}) {
  const map = { fitBounds: vi.fn(), jumpTo: vi.fn(), on: vi.fn() };
  vi.mocked(openMap).mockImplementation(async (_element, { aim }) => {
    aim(map as never);
    return map as never;
  });
  await drawPlacesMap(document.createElement('div'), [], { title: 'x', dark: false, signal: new AbortController().signal, pageScrolls: false, hash: true, bounds: WORLD, onPress: () => {}, ...more });
  return map;
}

describe('where a map of many sites opens (#181)', () => {
  it('is on all of them when nothing says where', async () => {
    expect((await opened()).fitBounds).toHaveBeenCalledWith(WORLD, expect.anything());
  });

  it('is where it was, or where its address says', async () => {
    const map = await opened({ camera: { center: [34, 27], zoom: 7 } });
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [34, 27], zoom: 7 });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });
});
