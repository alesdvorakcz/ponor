// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { functions } from '../../test/fakePlaces';
import { readCentres, readIndex, readPlaces } from '../catalogueLists';
import { marksOfCentres } from '../centresFile';
import { centresFileOf } from '../centresFileMade';
import type { ListMark } from '../map/placesMapData';
import { placesFileOf } from '../placesFileMade';
import { text } from '../text';

/** A map that has everything it is shown in view. */
let shown: readonly unknown[] = [0];
/** What is left on it, and what the page said each time it was given something else to show. */
let onIt: readonly ListMark[] = [];
let saidThen: (string | undefined)[] = [];
/** What of it is in view, when that is not all. */
let near: number[] | null = null;
/** Called as a new map is told which mark is chosen, the moment before it is given what stands on it. */
let asItComes = () => {};
const show = (all: readonly ListMark[], wanted: (mark: ListMark) => boolean) => {
  saidThen.push(document.querySelector('h1')?.textContent);
  shown = all;
  onIt = all.filter(wanted);
};
const DRAWN = { choose: () => asItComes(), show, spot: () => null, inView: () => near ?? shown.map((_one, at) => at), camera: () => ({ center: [0, 0], zoom: 1 }), focus() {}, lift() {} };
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
    shown = [0];
    saidThen = [];
    near = null;
    asItComes = () => {};
    draw.mockReset().mockImplementation(async (_element: HTMLElement, marks: readonly unknown[]) => {
      shown = marks;
      return DRAWN;
    });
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
    await openAgain();
  };
  /** Somebody who has been here is back. */
  const openAgain = async () => {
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

  describe('with its dive centres', () => {
    const CENTRES = centresFileOf(readIndex(functions.website_index!({})), readCentres(functions.website_places!({})));
    const answering = (centres: () => Response) => ask.mockImplementation(async (address) => (address === '/centres.json' ? centres() : Response.json(FILE)));
    const chip = () => [...ground.querySelectorAll('button')].find(({ textContent }) => textContent === text.centre.all)!;
    const press = async () => {
      await act(async () => chip().click());
      await isDrawn();
      await pass(0);
    };
    const heading = () => ground.querySelector('h1')?.textContent;
    const placed = FILE.sites.filter(([, , , latitude]) => latitude !== null).length;

    it('has none until somebody turns them on, and does not ask for them', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await pass(0);
      expect(chip().getAttribute('aria-pressed')).toBe('false');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(heading()).toBe(`${placed} sites on this map`);
    });

    it('shows them beside the sites, under a heading of their own, and takes them away again', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await press();
      expect(chip().getAttribute('aria-pressed')).toBe('true');
      expect(heading()).toBe(`${placed} sites and ${CENTRES.centres.length} centres on this map`);
      expect(ground.querySelector('.world-list h2')?.textContent).toBe('Dive centres');
      expect(ground.querySelectorAll('.world-list a[href^="/centre/"]')).toHaveLength(100);
      expect(ground.querySelector('.world-centres')?.textContent).toContain(text.worldMap.closer);
      await press();
      expect(heading()).toBe(`${placed} sites on this map`);
      expect(ground.querySelectorAll('.world-list a[href^="/centre/"]')).toHaveLength(0);
      await press();
      expect(ask.mock.calls.filter(([address]) => address === '/centres.json')).toHaveLength(1);
    });

    it('stand right after All on a phone and at the end of the row on a wide window, and are one switch', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      const row = () => [...ground.querySelectorAll('.kinds > li')];
      const [all, second] = row();
      expect([all?.textContent, second?.textContent, second?.className]).toEqual(['All', 'Dive centres', 'phone-only']);
      expect([row().at(-1)?.textContent, row().at(-1)?.className]).toEqual(['Dive centres', 'wide-only']);
      expect(row().filter(({ className }) => className !== '')).toHaveLength(2);
      await press();
      expect(row().filter((one) => one.textContent === 'Dive centres').map((one) => one.firstElementChild?.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    });

    it('are followed in the heading and the lists as the map is moved', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await press();
      near = [0, 1, placed + 3];
      await act(async () => draw.mock.lastCall![2].onRest());
      expect(heading()).toBe('2 sites and 1 centre on this map');
      expect([...ground.querySelectorAll('.world-centres a')].map((one) => one.getAttribute('href'))).toEqual([CENTRES.centres[3]![0]]);
    });

    it('says of a pressed one that it is a dive centre, and of a site nothing of the kind', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await press();
      const about = () => ground.querySelector('.card-about')?.textContent ?? '';
      await act(async () => draw.mock.lastCall![2].onPress(placed + 1));
      expect(about()).toMatch(/^Dive centre( · |$)/);
      await act(async () => draw.mock.lastCall![2].onPress(0));
      expect(about()).not.toContain('Dive centre');
    });

    it('closes the card of a centre with the centres, and does not open it again with them', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await press();
      await act(async () => draw.mock.lastCall![2].onPress(placed + 1));
      const card = () => ground.querySelector('.card strong')?.textContent;
      expect(card()).toBe(marksOfCentres(CENTRES)[1]![3].name);
      await press();
      expect(card()).toBeUndefined();
      await press();
      expect(card()).toBeUndefined();
    });

    it('keeps them when the sites are narrowed to a kind', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await press();
      const wreck = [...ground.querySelectorAll('button')].find(({ textContent }) => textContent === 'Wreck')!;
      await act(async () => wreck.click());
      await pass(0);
      expect(heading()).toMatch(new RegExp(`^\\d+ sites and ${CENTRES.centres.length} centres on this map$`));
      expect(heading()).not.toContain(`${placed} sites`);
      const wrecks = FILE.sites.filter(([, , , latitude, , , kinds]) => latitude !== null && kinds.includes('wreck'));
      expect(onIt.map(([, , , { path }]) => path)).toEqual([...wrecks.map(([path]) => path), ...CENTRES.centres.map(([path]) => path)]);
    });

    it('says so when they do not come, and has the sites as before', async () => {
      answering(() => new Response('null', { status: 503 }));
      await open();
      await isDrawn();
      await press();
      await pass(5_000);
      expect(ground.textContent).toContain('The dive centres could not be loaded.');
      expect(heading()).toBe(`${placed} sites on this map`);
      answering(() => Response.json(CENTRES));
      window.dispatchEvent(new Event('online'));
      await pass(100);
      expect(ground.textContent).not.toContain('could not be loaded');
      expect(heading()).toContain('centres on this map');
    });

    it('counts none before they are on the map, also while it is drawn anew', async () => {
      let turnDark = () => {};
      vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: (_: string, listener: () => void) => (turnDark = listener), removeEventListener: () => {} }));
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      const both = `${placed} sites and ${CENTRES.centres.length} centres on this map`;
      // The next map is on its way when they are turned on, and comes after them.
      let come = () => {};
      draw.mockImplementationOnce((_element: HTMLElement, marks: readonly unknown[]) => new Promise((made) => (come = () => void ((shown = marks), made(DRAWN)))));
      await act(async () => void turnDark());
      await pass(0);
      await act(async () => chip().click());
      await pass(100);
      expect(heading()).toBe(`${placed} sites on this map`);
      come();
      await isDrawn();
      expect(heading()).toBe(both);
      saidThen = [];
      // It comes to rest before it has anything of them.
      asItComes = () => draw.mock.lastCall![2].onRest();
      await act(async () => void turnDark());
      await isDrawn();
      expect(heading()).toBe(both);
      expect(new Set(saidThen)).toEqual(new Set([both]));
    });

    it('says that they did not come only while they are wanted, and not of a new try', async () => {
      answering(() => new Response('null', { status: 503 }));
      await open();
      await isDrawn();
      await press();
      const said = () => ground.querySelector('[role="status"]')?.textContent ?? null;
      expect(said()).toBe('');
      await pass(5_000);
      expect(said()).toBe('The dive centres could not be loaded.');
      // Under the row a phone would have it below its edge, and between the two it would push the row down from under the finger.
      expect(ground.querySelector('.world-head')!.contains(ground.querySelector('[role="status"]'))).toBe(true);
      expect(ground.querySelector('[role="status"]')!.compareDocumentPosition(ground.querySelector('.kinds')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await press();
      expect(ground.textContent).not.toContain('could not be loaded');
      await press();
      expect(said()).toBe('');
    });

    it('asks again at a press when what it asked for hangs', async () => {
      ask.mockImplementation((address) => (address === '/centres.json' ? new Promise<Response>(() => {}) : Promise.resolve(Response.json(FILE))));
      const asked = () => ask.mock.calls.filter(([address]) => address === '/centres.json').length;
      await open();
      await isDrawn();
      await press();
      // Turned off and on before anything is said, it waits for the one that is on its way.
      await press();
      await press();
      expect(asked()).toBe(1);
      await pass(11_000);
      expect(ground.textContent).toContain('could not be loaded');
      await press();
      answering(() => Response.json(CENTRES));
      await press();
      await pass(100);
      expect(asked()).toBe(2);
      expect(heading()).toContain('centres on this map');
    });

    it('has them on for somebody who comes back from one of them', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      await press();
      await act(async () => root.unmount());
      root = createRoot(ground);
      await openAgain();
      await isDrawn();
      await pass(0);
      expect(chip().getAttribute('aria-pressed')).toBe('true');
      expect(heading()).toContain('centres on this map');
    });

    it('does not call a dive centre a kind of site', async () => {
      answering(() => Response.json(CENTRES));
      await open();
      await isDrawn();
      expect(chip().closest('ul')?.getAttribute('aria-label')).toBe('What the map shows');
    });
  });
});
