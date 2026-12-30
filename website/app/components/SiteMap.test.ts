// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { drawSiteMap } from '../map/drawSiteMap.client';
import type { SiteMapData } from '../map/siteMapData';
import { SiteMap } from './SiteMap';

vi.mock('../map/drawSiteMap.client', () => ({ drawSiteMap: vi.fn() }));

const DATA: SiteMapData = { center: [33.92, 27.82], reach: [0, 0], marks: { type: 'FeatureCollection', features: [] } };
const POSITION = '27.8200, 33.9200';

describe('the ground under a site’s map (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  const show = () => act(async () => root.render(createElement(SiteMap, { data: DATA, name: 'Made-up Hull', position: POSITION })));

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.unstubAllGlobals();
  });

  it('says that the map could not be loaded, and still where the place is', async () => {
    vi.mocked(drawSiteMap).mockRejectedValue(new Error('no tiles'));
    await show();
    await vi.waitFor(() => expect(ground.textContent).toBe(`The map could not be loaded.${POSITION}`));
    expect(ground.querySelector('.map-drawn')).toBeNull();
  });

  it('says only where the place is while the map is on its way, and once it stands', async () => {
    let drawn = () => {};
    vi.mocked(drawSiteMap).mockReturnValue(new Promise((done) => (drawn = done)));
    await show();
    await vi.waitFor(() => expect(drawSiteMap).toHaveBeenCalled());
    expect(ground.textContent).toBe(POSITION);
    expect(ground.querySelector('.map-drawn')).toBeNull();
    await act(async () => drawn());
    await vi.waitFor(() => expect(ground.querySelector('.map-drawn')).not.toBeNull());
    expect(ground.textContent).toBe(POSITION);
  });
});
