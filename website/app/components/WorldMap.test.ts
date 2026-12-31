// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { functions } from '../../test/fakePlaces';
import { readIndex, readPlaces } from '../catalogueLists';
import { placesFileOf } from '../placesFileMade';
import { text } from '../text';

const DRAWN = { choose() {}, only() {}, spot: () => null, inView: () => [0], camera: () => ({ center: [0, 0], zoom: 1 }), focus() {}, lift() {} };
const draw = vi.hoisted(() => vi.fn());
vi.mock('../map/drawPlacesMap.client', () => ({ drawPlacesMap: draw }));
const FILE = placesFileOf(readIndex(functions.website_index!({})), readPlaces(functions.website_places!({})));

describe('the map page, when something on the way to it fails once (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  const ask = vi.fn<typeof fetch>();
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const drawnMap = () => ground.querySelector('.map-drawn');

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', ask.mockReset());
    draw.mockReset().mockResolvedValue(DRAWN);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  /** The page with nothing kept from the one before. */
  const open = async () => {
    vi.resetModules();
    const { WorldMap } = await import('./WorldMap');
    await act(async () => root.render(createElement(RouterProvider, { router: createMemoryRouter([{ path: '*', element: createElement(WorldMap) }]) })));
  };
  /** The map's script is brought in by a real `import()`, which no made-up clock moves on. */
  const isDrawn = async () => {
    for (let turn = 0; turn < 100 && drawnMap() === null; turn++) await act(() => new Promise<void>((next) => setImmediate(() => void vi.advanceTimersByTimeAsync(0).then(() => next()))));
    expect(drawnMap()).not.toBeNull();
  };

  it('has its map although its file did not come the first time, and says nothing of it', async () => {
    ask.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockImplementation(async () => Response.json(FILE));
    await open();
    await pass(500);
    expect(ground.textContent).not.toContain(text.noMap);
    await pass(600);
    await isDrawn();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('says so while the file does not come, and has its map once it does', async () => {
    ask.mockImplementation(async () => new Response('null', { status: 503 }));
    await open();
    await pass(5_000);
    expect(ground.textContent).toContain(text.noMap);
    ask.mockImplementation(async () => Response.json(FILE));
    window.dispatchEvent(new Event('online'));
    await isDrawn();
    expect(ground.textContent).not.toContain(text.noMap);
  });

  it('opens where its address said at the second try too, though the first took that out of the address', async () => {
    window.location.hash = '#9/27.8/34.3';
    ask.mockImplementation(async () => Response.json(FILE));
    draw.mockImplementationOnce(async () => {
      window.location.hash = '';
      throw new Error('no style');
    });
    await open();
    for (let turn = 0; turn < 100 && draw.mock.calls.length === 0; turn++) await act(() => new Promise<void>((next) => setImmediate(() => void vi.advanceTimersByTimeAsync(0).then(() => next()))));
    await pass(1_000);
    await isDrawn();
    expect(draw.mock.calls.map(([, , { camera }]) => camera)).toEqual([{ center: [34.3, 27.8], zoom: 9 }, { center: [34.3, 27.8], zoom: 9 }]);
  });
});
