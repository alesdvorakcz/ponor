// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Diver } from '../diver/diver';
import { useDiver } from '../diver/useDiver';
import { drawSiteMap } from '../map/drawSiteMap.client';
import type { SiteMapData } from '../map/siteMapData';
import { SiteMap } from './SiteMap';

vi.mock('../map/drawSiteMap.client', () => ({ drawSiteMap: vi.fn() }));
vi.mock('../diver/useDiver', () => ({ useDiver: vi.fn() }));

const DATA: SiteMapData = { center: [33.92, 27.82], reach: [0, 0], marks: { type: 'FeatureCollection', features: [] } };
const POSITION = '27.8200, 33.9200';

describe('the ground under a site’s map (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  const show = () => act(async () => root.render(createElement(SiteMap, { data: DATA, name: 'Made-up Hull', position: POSITION })));

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.mocked(useDiver).mockReturnValue({ state: 'none', diver: null });
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says that the map could not be loaded, and still where the place is', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(drawSiteMap).mockRejectedValue(new Error('no tiles'));
    await show();
    // After three tries, which take four seconds (`untilItComes.ts`).
    await vi.waitFor(() => expect(ground.textContent).toBe(`The map could not be loaded.${POSITION}`), 8_000);
    expect(ground.querySelector('.map-drawn')).toBeNull();
  }, 10_000);

  it('says only where the place is while the map is on its way, and once it stands', async () => {
    let drawn = () => {};
    vi.mocked(drawSiteMap).mockReturnValue(new Promise((done) => (drawn = () => done({ showDived: vi.fn() }))));
    await show();
    await vi.waitFor(() => expect(drawSiteMap).toHaveBeenCalled());
    expect(ground.textContent).toBe(POSITION);
    expect(ground.querySelector('.map-drawn')).toBeNull();
    await act(async () => drawn());
    await vi.waitFor(() => expect(ground.querySelector('.map-drawn')).not.toBeNull());
    expect(ground.textContent).toBe(POSITION);
  });

  /** #181, pick 13 A: the places near a site are marked as they are on every map. */
  it('is told where somebody has dived once that is known, and that nobody has when they sign out', async () => {
    const showDived = vi.fn<(timesAt: (place: { path: string; name: string }) => number) => void>();
    vi.mocked(drawSiteMap).mockResolvedValue({ showDived });
    await show();
    await vi.waitFor(() => expect(ground.querySelector('.map-drawn')).not.toBeNull());
    expect(showDived).not.toHaveBeenCalled();

    const near = { path: '/site/near-0000000000a2', name: 'Near' };
    const says = () => showDived.mock.lastCall?.[0](near);
    vi.mocked(useDiver).mockReturnValue({ state: 'here', diver: { user: 'anna', at: ({ path }) => (path === near.path ? 2 : 0), divesAt: () => [], last: () => null } satisfies Diver });
    await show();
    expect(says()).toBe(2);
    vi.mocked(useDiver).mockReturnValue({ state: 'none', diver: null });
    await show();
    expect(says()).toBe(0);
  });
});
