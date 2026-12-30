// @vitest-environment happy-dom
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NewPageFocus } from './NewPageFocus';

const page = (name: string) => ({ path: `/${name}`, element: createElement('h1', null, name) });

describe('a page reached by a click inside the website (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  let router: ReturnType<typeof createMemoryRouter>;
  const go = (to: string | number) => act(async () => router.navigate(to as string));
  const inFocus = () => [document.activeElement?.tagName, document.activeElement?.textContent];

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
    router = createMemoryRouter(
      [{ element: createElement(Fragment, null, createElement(Outlet), createElement(NewPageFocus)), children: [page('one'), page('two')] }],
      { initialEntries: ['/one'] },
    );
    await act(async () => root.render(createElement(RouterProvider, { router })));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.unstubAllGlobals();
  });

  it('is told to a screen reader by its heading, which takes the focus', async () => {
    await go('/two');
    expect(inFocus()).toEqual(['H1', 'two']);
  });

  it('is told again on the way back, when the heading had the focus already', async () => {
    await go('/two');
    const told: (string | null)[] = [];
    ground.addEventListener('focusin', (event) => told.push((event.target as HTMLElement).textContent));
    await go(-1);
    expect(told).toEqual(['one']);
  });

  it('leaves the focus alone on the first page, and on the way to a source of the same page', async () => {
    expect(inFocus()[0]).toBe('BODY');
    await go('/one#source-1');
    expect(inFocus()[0]).toBe('BODY');
  });
});
