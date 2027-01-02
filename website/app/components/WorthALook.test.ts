// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlacePhoto } from '../placePhoto';
import type { LookKind } from '../worthALookView';

const place = (name: string) => ({ path: `/site/${name}`, name, where: 'Egypt', depth: null, hook: `Why ${name}.`, photo: null });
const withPhoto = (name: string) => ({
  ...place(name),
  photo: { file: `/photos/${name}-plain.webp`, width: 1200, height: 800, shows: `Picture of ${name}`, credit: `1918 · ${name}'s author`, licence: { text: 'CC BY 2.0', url: 'https://example.com/by' }, source: 'https://example.com/file' } satisfies PlacePhoto,
});
const kinds: LookKind[] = [
  { title: 'A wreck', places: [place('W1'), place('W2')] },
  { title: 'For the animals', places: [place('A1'), place('A2'), place('A3')] },
  { title: 'Like nowhere else', places: [place('U1'), place('U2')] },
];

describe('the places worth a look, on the page (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  let WorthALook: typeof import('./WorthALook').WorthALook;
  const page = (its: LookKind[]) => createElement(RouterProvider, { router: createMemoryRouter([{ path: '*', element: createElement(WorthALook, { look: { day: 0, kinds: its } }) }]) });
  const show = (its: LookKind[]) => act(async () => root.render(page(its)));
  const names = () => [...ground.querySelectorAll('strong')].map(({ textContent }) => textContent);
  const button = () => ground.querySelector('button');
  const press = () => act(async () => button()!.click());

  beforeEach(async () => {
    // A page just loaded has pressed nothing.
    vi.resetModules();
    ({ WorthALook } = await import('./WorthALook'));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows three others at a press, round and round, and tells them to whoever listens', async () => {
    await show(kinds);
    expect(names()).toEqual(['W1', 'A1', 'U1']);
    await press();
    expect(names()).toEqual(['W2', 'A2', 'U2']);
    await press();
    expect(names()).toEqual(['W1', 'A3', 'U1']);
    expect(ground.querySelector('[aria-live=polite]')?.textContent).toContain('Why A3.');
    expect([...ground.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['/site/W1', '/site/A3', '/site/U1']);
  });

  it('has the ones somebody was looking at when they come back to it', async () => {
    await show(kinds);
    await press();
    await act(async () => root.unmount());
    root = createRoot(ground);
    await show(kinds);
    expect(names()).toEqual(['W2', 'A2', 'U2']);
  });

  it('keeps the button under the pointer, whatever the others are as long as', async () => {
    await show(kinds);
    const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const tops = [500, 560];
    vi.spyOn(button()!, 'getBoundingClientRect').mockImplementation(() => ({ top: tops.shift() ?? 560 }) as DOMRect);
    await press();
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: 'instant' });
  });

  it('has no button before it would do something, and keeps its room', () => {
    const sent = renderToString(page(kinds));
    expect(sent).toContain('W1');
    expect(sent).toMatch(/<button[^>]*disabled/);
  });

  it('has none at all when there are no others', async () => {
    await show(kinds.map(({ title, places }) => ({ title, places: places.slice(0, 1) })));
    expect(button()).toBeNull();
  });

  it('puts the one with a picture first, with whose it is, and a press on the picture leads to the place', async () => {
    await show([kinds[0]!, { title: 'For the animals', places: [withPhoto('A1'), place('A2')] }, kinds[2]!]);
    expect(names()).toEqual(['A1', 'W1', 'U1']);
    const figure = ground.querySelector('figure')!;
    expect(figure.textContent).toContain('1918 · A1\'s author · CC BY 2.0 · Wikimedia Commons');
    expect([...figure.querySelectorAll('a')].map((link) => [link.getAttribute('href'), link.tabIndex])).toEqual([['/site/A1', -1], ['https://example.com/by', 0], ['https://example.com/file', 0]]);
    const image = figure.querySelector('img')!;
    expect([image.getAttribute('width'), image.getAttribute('height'), image.alt, image.closest('a')?.getAttribute('href')]).toEqual(['1200', '800', 'Picture of A1', '/site/A1']);
    expect([...ground.querySelectorAll('li')].map((one) => one.querySelector('.look-kind')?.textContent)).toEqual(['A wreck', 'Like nowhere else']);
  });

  it('brings a new image with the next place, and keeps the button somebody is pressing', async () => {
    await show([{ title: 'A wreck', places: [withPhoto('W1'), withPhoto('W2')] }, kinds[1]!, kinds[2]!]);
    const [image, pressing] = [ground.querySelector('img'), button()];
    await press();
    expect(ground.querySelector('img')?.getAttribute('src')).toBe('/photos/W2-plain.webp');
    expect(ground.querySelector('img')).not.toBe(image);
    expect(button()).toBe(pressing);
  });

  it('keeps the button too when the next three have no picture at all', async () => {
    // As if the picture came to one place alone: the rule puts it into every three, so it is taken away by hand.
    await show([{ title: 'A wreck', places: [withPhoto('W1')] }, { title: 'x', places: [place('A1'), place('A2')] }, { title: 'y', places: [place('U1'), place('U2')] }]);
    expect(button()).toBeNull();
    await show(kinds.map(({ title, places }, at) => ({ title, places: at === 0 ? [withPhoto('W1'), place('W2')] : places })));
    const pressing = button();
    await show(kinds);
    expect(ground.querySelector('figure')).toBeNull();
    expect(button()).toBe(pressing);
  });
});
