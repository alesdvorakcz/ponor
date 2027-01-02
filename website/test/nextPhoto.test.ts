// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

import SitePage from '../app/routes/site';
import { readSiteAnswer } from '../app/siteAnswer';
import { sitePageView } from '../app/sitePage';
import { answers, ENDS } from './fakeCatalogue';

vi.mock('../app/map/drawSiteMap.client', () => ({ drawSiteMap: vi.fn(() => new Promise(() => {})) }));

/**
 * A browser goes on showing an image's last file until its next one has come. So another ship stood over the new place's
 * author and licence, for as long as a slow connection took (#267).
 */
it('brings a new image with a new place, and not the old one with a new address', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const views = [ENDS.full, ENDS.rich].map((end) => {
    const answer = readSiteAnswer(answers[end]);
    if (answer.kind !== 'site') throw new Error(answer.kind);
    return sitePageView(answer);
  });
  const Page = () => {
    const { pathname } = useLocation();
    return createElement(SitePage as never, { loaderData: { kind: 'site', view: views.find(({ path }) => path === pathname) } } as never);
  };
  const router = createMemoryRouter([{ path: '*', element: createElement(Page) }], { initialEntries: [views[0]!.path] });
  const ground = document.body.appendChild(document.createElement('div'));
  const root = createRoot(ground);
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const image = () => ground.querySelector('figure.photo img');

  const first = image();
  expect(first?.getAttribute('src')).toBe('/photos/ss-kelpstone-1a2b3c4d-plain.webp');
  await act(async () => router.navigate(views[1]!.path));
  expect(image()?.getAttribute('src')).toBe('/photos/old-pit-5e6f7a8b-plain.webp');
  expect(image()).not.toBe(first);

  await act(async () => root.unmount());
  ground.remove();
  vi.unstubAllGlobals();
});
