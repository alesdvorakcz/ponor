// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root as ReactRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { drawSiteMap } from '../app/map/drawSiteMap.client';
import { loadPlaces } from '../app/placesInBrowser';
import Root, { shouldRevalidate } from '../app/root';
import SitePage from '../app/routes/site';
import { sessionKey } from '../app/session';
import { readSiteAnswer } from '../app/siteAnswer';
import { sitePageView } from '../app/sitePage';
import { answers, ENDS, idOf } from './fakeCatalogue';
import { ANNA, answerDiver, dive, FAKE_URL, type FakeTables, session } from './fakeDiver';

/**
 * **The whole way** (#181): the page as the website puts it together, over what a diver's browser is answered. Every
 * part has a test of its own with the others made up, and they all passed with nothing connected to anything.
 */
vi.mock('../app/map/drawSiteMap.client', () => ({ drawSiteMap: vi.fn() }));
vi.mock('../app/placesInBrowser', () => ({ loadPlaces: vi.fn() }));

const answer = readSiteAnswer(answers[ENDS.full]);
if (answer.kind !== 'site') throw new Error('The fake has no such site');
const view = sitePageView(answer);
const near = view.near[0]!;
const nearEnd = near.path.slice(-12);

let ground: HTMLElement;
let root: ReactRoot;
let router: ReturnType<typeof createMemoryRouter>;
const showDived = vi.fn<(timesAt: (place: { path: string; name: string }) => number) => void>();

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.setItem(sessionKey(FAKE_URL), JSON.stringify(session(ANNA)));
  const tables: FakeTables = {
    dives: [dive({ site_id: idOf(ENDS.full), date: '2026-05-12', max_depth_m: 29.6 }), dive({ site_id: idOf(ENDS.full), date: '2025-09-03' }), dive({ site_id: idOf(nearEnd) })],
    profiles: [{ id: ANNA, dives_before: 10 }],
    dive_sites: [],
  };
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    const { status, body, headers } = answerDiver(tables, address, new Headers(init?.headers));
    return new Response(JSON.stringify(body), { status, headers });
  });
  vi.mocked(drawSiteMap).mockResolvedValue({ showDived });
  vi.mocked(loadPlaces).mockResolvedValue({ regions: [], countries: [], kinds: {}, sites: [[near.path, near.name, 0, 1, 1, 1, [], 0, -1, -1, 0]] });

  ground = document.body.appendChild(document.createElement('div'));
  root = createRoot(ground);
  const page = createElement(SitePage as never, { loaderData: { kind: 'site', view } } as never);
  router = createMemoryRouter(
    [{ path: '/', element: createElement(Root as never, { loaderData: { dives: { url: FAKE_URL, key: 'public' } } } as never), children: [{ path: '*', element: page }] }],
    { initialEntries: [view.path] },
  );
  await act(async () => root.render(createElement(RouterProvider, { router })));
});
afterEach(async () => {
  await act(async () => root.unmount());
  ground.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('shows a signed-in diver their dives on a site’s page, and where else they have dived', async () => {
  await vi.waitFor(() => expect(ground.querySelector('.panel-dived')?.textContent).toBe('You dived here twice, last on 12 May 2026'));
  expect([...ground.querySelectorAll('#your-dives li')].map((row) => row.textContent)).toEqual(['12 May 2026#1229.6 m', '3 Sep 2025#11']);
  expect(document.documentElement.classList.contains('signed-in')).toBe(true);

  const counted = (place: Element) => place.querySelector('.dive-count')?.textContent;
  expect([...ground.querySelectorAll('.near .places li')].filter(counted).map((row) => [row.querySelector('a')?.getAttribute('href'), counted(row)])).toEqual([[near.path, '1, you dived here once']]);
  await vi.waitFor(() => expect(showDived).toHaveBeenCalled());
  expect(showDived.mock.lastCall?.[0](near)).toBe(1);

  const field = ground.querySelector('input')!;
  await act(async () => field.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, near.name);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await vi.waitFor(() => expect(ground.querySelector('.offers .dive-count')?.textContent).toBe('1, you dived here once'));
});

/** The library takes a session away that the server will not renew, and tells this tab nothing. */
it('looks on every page whether somebody is still signed in', async () => {
  await vi.waitFor(() => expect(ground.querySelector('.panel-dived a')).not.toBeNull());
  localStorage.clear();
  await act(async () => router.navigate('/privacy'));
  expect(document.documentElement.classList.contains('signed-in')).toBe(false);
  expect(ground.querySelector('.panel-dived a')).toBeNull();
});

it('asks nothing of the root at a click, or a page of words could not open without the server', () => {
  expect(shouldRevalidate()).toBe(false);
});
