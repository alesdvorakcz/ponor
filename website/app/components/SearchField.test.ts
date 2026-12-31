// @vitest-environment happy-dom
import { act, createElement, Fragment, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { functions } from '../../test/fakePlaces';
import { readIndex, readPlaces } from '../catalogueLists';
import { placesFileOf } from '../placesFileMade';
import { loadPlaces } from '../placesInBrowser';
import { SearchField } from './SearchField';

vi.mock('../placesInBrowser', () => ({ loadPlaces: vi.fn() }));
const FILE = placesFileOf(readIndex(functions.website_index!({})), readPlaces(functions.website_places!({})));

/** A results page, on which another search puts other words in. */
function Wanted() {
  const [wanted, setWanted] = useState('first');
  return createElement(Fragment, null, createElement('button', { onClick: () => setWanted('second') }), createElement(SearchField, { wanted }));
}

describe('the search field (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  let router: ReturnType<typeof createMemoryRouter>;
  const field = () => ground.querySelector('input')!;
  const offered = () => [...ground.querySelectorAll('[role=option]')];
  const chosen = () => ground.querySelector('[aria-selected=true]')?.id ?? null;
  const type = (words: string) =>
    act(async () => {
      field().focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
  const press = (key: string) => act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.mocked(loadPlaces).mockReset().mockResolvedValue(FILE);
    ground = document.body.appendChild(document.createElement('div'));
    router = createMemoryRouter([{ path: '*', element: createElement(SearchField, {}) }]);
    root = createRoot(ground);
    await act(async () => root.render(createElement(RouterProvider, { router })));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.unstubAllGlobals();
  });

  it('asks for the places when somebody comes to it, and not before', async () => {
    expect(loadPlaces).not.toHaveBeenCalled();
    await act(async () => field().focus());
    expect(loadPlaces).toHaveBeenCalledTimes(1);
    expect(offered()).toEqual([]);
    expect(field().getAttribute('aria-expanded')).toBe('false');
  });

  it('offers what there is, each a way to its page, and everything at the end', async () => {
    await type('red');
    expect(offered().map((one) => one.getAttribute('href'))).toEqual(['/region/red-cove', '/region/red-cove', '/site/red-wall-bb0000000001', '/search?q=red']);
    expect(offered().at(-1)?.textContent).toBe('Everything for “red”');
    expect(field().getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(field().getAttribute('aria-controls')!)?.getAttribute('role')).toBe('listbox');
    await type('xyzzy');
    expect(offered()).toEqual([]);
  });

  it('is gone through with the arrows, and opens what is chosen', async () => {
    await type('red');
    expect(chosen()).toBeNull();
    await press('ArrowDown');
    expect(chosen()).toBe(offered()[0]?.id);
    expect(field().getAttribute('aria-activedescendant')).toBe(offered()[0]?.id);
    await press('ArrowUp');
    await press('ArrowUp');
    expect(chosen()).toBe(offered().at(-1)?.id);
    await press('ArrowUp');
    await press('Enter');
    expect(router.state.location.pathname).toBe('/site/red-wall-bb0000000001');
    expect(offered()).toEqual([]);
  });

  it('searches for what is typed when nothing is chosen', async () => {
    await type('red');
    await act(async () => field().form!.requestSubmit());
    expect(router.state.location.pathname + router.state.location.search).toBe('/search?q=red');
    expect(offered()).toEqual([]);
  });

  it('closes with Escape and keeps what is typed, and opens again with more', async () => {
    await type('red');
    await press('Escape');
    expect(offered()).toEqual([]);
    expect(field().value).toBe('red');
    await type('red w');
    expect(offered().map((one) => one.getAttribute('href'))).toEqual(['/site/red-wall-bb0000000001', '/search?q=red%20w']);
  });

  it('asks for the places when somebody was in the field before the script', async () => {
    // The focus came before React did, so nothing heard it.
    vi.mocked(loadPlaces).mockClear();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), 'red');
    await act(async () => void field().dispatchEvent(new Event('input', { bubbles: true })));
    expect(loadPlaces).toHaveBeenCalled();
    expect(offered().length).toBeGreaterThan(1);
  });

  it('keeps the focus and takes the new words when the page has another search', async () => {
    await act(async () => root.render(createElement(RouterProvider, { router: createMemoryRouter([{ path: '*', element: createElement(Wanted) }]) })));
    await act(async () => field().focus());
    await act(async () => ground.querySelector('button')!.click());
    expect(field().value).toBe('second');
    expect(document.activeElement).toBe(field());
  });

  it('does not break on half an emoji', async () => {
    await type('red\ud83d');
    await act(async () => field().form!.requestSubmit());
    await type('red \ud83d');
    expect(ground.querySelector('input')).not.toBeNull();
  });

  it('is a plain form when the places do not come', async () => {
    vi.mocked(loadPlaces).mockRejectedValue(new Error('no file'));
    await type('red');
    expect(offered()).toEqual([]);
    await act(async () => field().form!.requestSubmit());
    expect(router.state.location.search).toBe('?q=red');
  });
});
