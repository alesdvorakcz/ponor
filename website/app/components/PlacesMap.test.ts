// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { functions, REGIONS } from '../../test/fakePlaces';
import { readPlaces } from '../catalogueLists';
import type { AskedOfList } from '../listAddress';
import { sitesView } from '../listPage';
import type { Diver } from '../diver/diver';
import { type DiverState, useDiver } from '../diver/useDiver';
import { drawPlacesMap, type DrawnPlaces } from '../map/drawPlacesMap.client';
import { SitesPage } from './SitesPage';

vi.mock('../map/drawPlacesMap.client', () => ({ drawPlacesMap: vi.fn() }));
vi.mock('../diver/useDiver', () => ({ useDiver: vi.fn() }));

const SITES = readPlaces(functions.website_places!({ p_region: REGIONS.longBay.id }));
const viewOf = (asked: AskedOfList) => sitesView({ sites: SITES, asked, path: '/region/long-bay', name: 'Long Bay', from: 'regions', regionNames: new Map() })!;

describe('a map of many sites (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  const drawn = { choose: vi.fn(), show: vi.fn(), spot: vi.fn(() => ({ x: 50, y: 50 })), lift: vi.fn(), inView: () => [], camera: () => ({ center: [30, 20] as [number, number], zoom: 7 }), focus: vi.fn() } satisfies DrawnPlaces;
  const show = (asked: AskedOfList) =>
    act(async () => root.render(createElement(RouterProvider, { router: createMemoryRouter([{ path: '*', element: createElement(SitesPage, { view: viewOf(asked) }) }]) })));
  const lastDrawing = () => vi.mocked(drawPlacesMap).mock.lastCall!;
  const press = (at: number | null) => act(async () => lastDrawing()[2].onPress(at));
  const card = () => ground.querySelector('.card strong')?.textContent ?? null;
  let turnDark = () => {};

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: (_: string, listener: () => void) => (turnDark = listener), removeEventListener: () => {} }));
    vi.mocked(drawPlacesMap).mockReset().mockResolvedValue(drawn);
    vi.mocked(useDiver).mockReturnValue({ state: 'none', diver: null });
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
    await show({ page: 1, kind: null });
    await vi.waitFor(() => expect(ground.querySelector('.map-drawn')).not.toBeNull());
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.unstubAllGlobals();
  });

  it('has the confirmed ones told from the others', () => {
    const sure = lastDrawing()[1].filter(([, , of]) => of === 1).map(([, , , { path }]) => path.slice(-12));
    expect(sure).toEqual(expect.arrayContaining(SITES.filter(({ research, latitude }) => research === 'verified' && latitude !== null).map(({ end }) => end)));
    expect([sure.length > 0, sure.length < lastDrawing()[1].length]).toEqual([true, true]);
    expect(lastDrawing()[1].some(([, , of]) => of === 2)).toBe(false);
  });

  it('says what a mark is, and nothing once the map beside it is pressed', async () => {
    await press(4);
    expect(card()).toBe('Kelp Stone 005');
    await press(null);
    expect(card()).toBeNull();
  });

  it('closes the card of a list that is narrowed: the same place among other marks is another site', async () => {
    await press(4);
    await show({ page: 1, kind: 'wreck' });
    expect(card()).toBeNull();
    await vi.waitFor(() => expect(lastDrawing()[1]).toHaveLength(26));
    await press(4);
    expect(card()).toBe('Kelp Stone 017');
  });

  it('is opened again where it was when the browser turns dark, with its card beside its mark', async () => {
    expect(lastDrawing()[2].camera ?? null).toBeNull();
    await press(4);
    drawn.choose.mockClear();
    drawn.spot.mockClear();
    await act(async () => turnDark());
    await vi.waitFor(() => expect(drawPlacesMap).toHaveBeenCalledTimes(2));
    expect(lastDrawing()[2].camera).toEqual({ center: [30, 20], zoom: 7 });
    await vi.waitFor(() => expect(drawn.choose).toHaveBeenLastCalledWith(4));
    expect(drawn.spot).toHaveBeenCalledWith(4);
    expect(card()).toBe('Kelp Stone 005');
  });

  /** #181, pick 13 A. Their dives come a moment after the page. */
  it('is given how often somebody has dived at each once that is known, and again when it is drawn anew', async () => {
    const times = (path: string) => (path.endsWith(SITES[4]!.end) ? 3 : 0);
    const counts = () => (drawn.show.mock.lastCall as unknown as Parameters<DrawnPlaces['show']>)[2];
    await vi.waitFor(() => expect(counts()).toBeNull());
    const its: DiverState = { state: 'here', diver: { user: 'anna', at: ({ path }) => times(path), divesAt: () => [], last: () => null } satisfies Diver };
    vi.mocked(useDiver).mockReturnValue(its);
    await show({ page: 1, kind: null });
    await vi.waitFor(() => expect(counts()).toEqual(lastDrawing()[1].map(([, , , { path }]) => times(path))));
    expect(counts()).toContain(3);

    // In the list beside it too, and read out.
    const row = [...ground.querySelectorAll('.places a')].find((one) => times(one.getAttribute('href') ?? '') === 3);
    expect(row?.querySelector('strong')?.textContent).toMatch(/3, you dived here 3 times$/);
    expect(ground.querySelectorAll('.places .dive-count')).toHaveLength(1);
    await press(lastDrawing()[1].findIndex(([, , , { path }]) => times(path) === 3));
    expect(ground.querySelector('.card .dive-count')?.textContent).toBe('3, you dived here 3 times');

    drawn.show.mockClear();
    let finish: (its: DrawnPlaces) => void = () => {};
    vi.mocked(drawPlacesMap).mockReturnValueOnce(new Promise((done) => (finish = done)));
    await act(async () => void turnDark());
    await act(async () => finish(drawn));
    await vi.waitFor(() => expect(counts()).toContain(3));
  });

  it('gives the focus back to the map when Escape closes the card it was in', async () => {
    await press(4);
    const link = ground.querySelector<HTMLAnchorElement>('.card a')!;
    link.focus();
    await act(async () => void link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(card()).toBeNull();
    expect(drawn.focus).toHaveBeenCalled();
  });
});
