// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { openMap } from './baseMap.client';
import { drawPlacesMap } from './drawPlacesMap.client';
import type { Bounds } from './placesMapData';

vi.mock('./baseMap.client', () => ({ openMap: vi.fn() }));

const WORLD: Bounds = [[-168, -55], [191, 74]];

/** Opens a map as MapLibre does: with a place in the address it goes there, and without one it writes its own. */
async function opened(at: string, more: object = {}) {
  window.location.hash = at;
  const map = { fitBounds: vi.fn(), jumpTo: vi.fn(), on: vi.fn() };
  vi.mocked(openMap).mockImplementation(async (_element, { aim }) => {
    if (window.location.hash === '') window.location.hash = '#0/0/0';
    aim(map as never);
    return map as never;
  });
  await drawPlacesMap(document.createElement('div'), [], { title: 'x', dark: false, signal: new AbortController().signal, pageScrolls: false, hash: true, bounds: WORLD, onPress: () => {}, ...more });
  return map;
}

describe('where a map of many sites opens (#181)', () => {
  afterEach(() => void (window.location.hash = ''));

  it('is on all of them when its address says nothing', async () => {
    expect((await opened('')).fitBounds).toHaveBeenCalledWith(WORLD, expect.anything());
    expect((await opened('#sources')).fitBounds).toHaveBeenCalled();
  });

  it('is where its address says', async () => {
    const map = await opened('#6.6/27.3/-34.1');
    expect([map.fitBounds.mock.calls, map.jumpTo.mock.calls]).toEqual([[], []]);
  });

  it('is where it was when it is drawn again', async () => {
    const map = await opened('', { camera: { center: [34, 27], zoom: 7 } });
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [34, 27], zoom: 7 });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });
});
