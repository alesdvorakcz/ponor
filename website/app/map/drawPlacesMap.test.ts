// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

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

  const opening = { title: 'x', dark: false, signal: new AbortController().signal, pageScrolls: false, bounds: WORLD, onPress: () => {} };

  describe('as it is dressed', () => {
    afterEach(() => void vi.unstubAllGlobals());
    /** What the map is told to draw, on a screen of so many points to a pixel. */
    const dressed = async (points = 1, without: 'roundRect' | null = null) => {
      vi.stubGlobal('devicePixelRatio', points);
      const pen = { scale() {}, beginPath() {}, rect: vi.fn(), roundRect: without === null ? () => {} : undefined, fill() {}, stroke() {}, arc() {}, closePath() {}, fillText: vi.fn(), getImageData: (_x: number, _y: number, width: number) => ({ width }) };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never);
      const [layers, images] = [[] as { id: string; type: string; layout?: Record<string, unknown> }[], [] as { width: number; pixelRatio: number }[]];
      vi.mocked(openMap).mockImplementation(async (_element, { dress }) => {
        dress({ addSource() {}, addImage: (_name: string, { width }: { width: number }, { pixelRatio }: { pixelRatio: number }) => images.push({ width, pixelRatio }), addLayer: (layer: never) => layers.push(layer) } as never, { ink: '#000', ground: '#fff', quiet: '#888' } as never);
        return map as never;
      });
      await drawPlacesMap(document.createElement('div'), [], opening);
      return { layers, images, pen, squares: layers.filter(({ type }) => type === 'symbol') };
    };

    it('takes no name off the map for a centre’s square, as it takes none for a site’s dot', async () => {
      const { squares } = await dressed();
      expect(squares.map(({ id, layout }) => [id, layout?.['icon-allow-overlap'], layout?.['icon-ignore-placement']])).toEqual([['places-centre', true, true], ['places-chosen-centre', true, true], ['places-dived', true, true]]);
    });

    it('has the centres under the sites', async () => {
      const order = (await dressed()).layers.map(({ id }) => id);
      expect(order.indexOf('places-centre')).toBeLessThan(Math.min(order.indexOf('places-other'), order.indexOf('places-confirmed')));
    });

    it('has its sites also in a browser that draws no round corners', async () => {
      const { layers, pen } = await dressed(1, 'roundRect');
      expect(layers.map(({ id }) => id)).toEqual(expect.arrayContaining(['places-other', 'places-confirmed']));
      expect(pen.rect).toHaveBeenCalled();
    });

    it('draws a square for the screen it is on, and none so small that a side of it is lost', async () => {
      expect((await dressed(1)).images).toEqual([{ width: 12, pixelRatio: 1 }, { width: 25, pixelRatio: 1 }]);
      const { images, squares } = await dressed(1.25);
      expect(images).toEqual([{ width: 24, pixelRatio: 2 }, { width: 50, pixelRatio: 2 }]);
      const sizes = (squares[0]?.layout?.['icon-size'] as unknown[]).slice(3).filter((_one, at) => at % 2 === 1) as number[];
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.6);
    });
  });

  describe('under a pointer', () => {
    const heard = () => map.on.mock.calls as [type: string, ...rest: unknown[]][];
    const KINDS = ['places-centre', 'places-confirmed', 'places-dived', 'places-other'];

    it('is what was pressed, whichever it is', async () => {
      map.on.mockClear();
      const onPress = vi.fn();
      const under = { id: '' };
      const asked = (_box: unknown, { layers }: { layers: string[] }) => (layers.includes(under.id) ? [{ properties: { at: 0 } }] : []);
      vi.mocked(openMap).mockResolvedValue({ ...map, queryRenderedFeatures: asked } as never);
      await drawPlacesMap(document.createElement('div'), [mark(1, 1, 2)], { ...opening, onPress });
      const click = heard().find(([type]) => type === 'click')![1] as (event: object) => void;
      for (const id of [...KINDS, 'water']) {
        under.id = id;
        click({ point: { x: 1, y: 1 }, originalEvent: {} });
      }
      expect(onPress.mock.calls).toEqual([[0], [0], [0], [0], [null]]);
    });

    it('is told apart from the water as one, so a dot on a square does not take the hand away', async () => {
      map.on.mockClear();
      vi.mocked(openMap).mockResolvedValue(map as never);
      await drawPlacesMap(document.createElement('div'), [], opening);
      for (const type of ['mouseenter', 'mouseleave']) expect(heard().filter(([one]) => one === type).map(([, layers]) => [...(layers as string[])].sort())).toEqual([KINDS]);
    });
  });

  it('is chosen in its own shape, a centre’s a square', async () => {
    const [setFilter, setLayoutProperty] = [vi.fn(), vi.fn()];
    vi.mocked(openMap).mockResolvedValue({ ...map, setFilter, setLayoutProperty } as never);
    const drawn = await drawPlacesMap(document.createElement('div'), [], { title: 'x', dark: false, signal: new AbortController().signal, pageScrolls: false, bounds: WORLD, onPress: () => {} });
    drawn.choose(7);
    expect(setFilter.mock.calls).toEqual([
      ['places-chosen', ['all', ['==', ['get', 'at'], 7], ['!=', ['get', 'kind'], 2]]],
      ['places-chosen-centre', ['all', ['==', ['get', 'at'], 7], ['==', ['get', 'kind'], 2]]],
    ]);
    // Somebody's own place is its count, and that grows over the larger dot.
    expect(setLayoutProperty.mock.calls).toEqual([['places-dived', 'icon-size', ['case', ['==', ['get', 'at'], 7], 1.25, 1]]]);
  });

  /** #181, pick 13 A: the number of somebody's own dives in place of the dot. */
  it('is how many times somebody has dived there, each number a picture made once', async () => {
    const pen = { scale() {}, beginPath() {}, arc() {}, closePath() {}, fill() {}, stroke() {}, fillText: vi.fn(), getImageData: (_x: number, _y: number, width: number) => ({ width }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never);
    const images = new Map<string, number>();
    vi.mocked(openMap).mockResolvedValue({ ...map, hasImage: (name: string) => images.has(name), addImage: (name: string, { width }: { width: number }) => images.set(name, width) } as never);
    const sites = [mark(1, 1, 1), mark(2, 2, 0), mark(3, 3, 1), mark(4, 4, 1)];
    const drawn = await drawPlacesMap(document.createElement('div'), sites, opening);
    drawn.show(sites, () => true, [3, 0, 12, 3]);
    const { features } = setData.mock.lastCall![0] as { features: { properties: { dived?: number } }[] };
    expect(features.map(({ properties }) => properties.dived)).toEqual([3, undefined, 12, 3]);
    // As wide as the app's: 21 px, and wider for more figures.
    expect([...images]).toEqual([['dived-3', 21], ['dived-12', 28]]);
    expect(pen.fillText.mock.calls.map(([said]) => said)).toEqual(['3', '12']);
    drawn.show(sites, () => true, [3, 3, 3, 3]);
    expect(pen.fillText).toHaveBeenCalledTimes(2);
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
