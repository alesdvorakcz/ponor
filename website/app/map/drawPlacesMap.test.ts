// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

import { openMap } from './baseMap.client';
import { drawPlacesMap } from './drawPlacesMap.client';
import type { Bounds, ListMark } from './placesMapData';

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

describe('what stands on a map of many places (#181)', () => {
  const mark = (longitude: number, latitude: number, kind: 0 | 1 | 2): ListMark => [longitude, latitude, kind, { path: '/', name: 'x', about: null, depth: null, end: null }];
  const setData = vi.fn();
  const map = {
    on: vi.fn(), getSource: () => ({ setData }), getCenter: () => ({ lng: 0, lat: 0 }), project: ([x, y]: [number, number]) => ({ x, y }),
    getBounds: () => ({ getSouth: () => -10, getNorth: () => 10, getEast: () => 20, getWest: () => -20 }),
  };

  it('is chosen in its own shape, a centre’s a square', async () => {
    const setFilter = vi.fn();
    vi.mocked(openMap).mockResolvedValue({ ...map, setFilter } as never);
    const drawn = await drawPlacesMap(document.createElement('div'), [], { title: 'x', dark: false, signal: new AbortController().signal, pageScrolls: false, bounds: WORLD, onPress: () => {} });
    drawn.choose(7);
    expect(setFilter.mock.calls).toEqual([
      ['places-chosen', ['all', ['==', ['get', 'at'], 7], ['!=', ['get', 'kind'], 2]]],
      ['places-chosen-centre', ['all', ['==', ['get', 'at'], 7], ['==', ['get', 'kind'], 2]]],
    ]);
  });

  it('can be more than it was drawn with, and each is told by its place among all of them', async () => {
    vi.mocked(openMap).mockResolvedValue(map as never);
    const sites = [mark(1, 1, 1), mark(2, 2, 0)];
    const drawn = await drawPlacesMap(document.createElement('div'), sites, { title: 'x', dark: false, signal: new AbortController().signal, pageScrolls: false, bounds: WORLD, onPress: () => {} });
    expect([drawn.inView(), drawn.spot(2)]).toEqual([[0, 1], null]);
    drawn.show([...sites, mark(3, 3, 2), mark(170, 3, 2)], ([, , kind]) => kind !== 0);
    const { features } = setData.mock.lastCall![0] as { features: { properties: object }[] };
    expect(features.map(({ properties }) => properties)).toEqual([{ at: 0, kind: 1 }, { at: 2, kind: 2 }, { at: 3, kind: 2 }]);
    expect([drawn.inView(), drawn.spot(2)]).toEqual([[0, 1, 2], { x: 3, y: 3 }]);
    drawn.show(sites, () => true);
    expect([drawn.inView(), drawn.spot(2)]).toEqual([[0, 1], null]);
  });
});
