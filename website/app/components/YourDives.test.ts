// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Diver, MyDive } from '../diver/diver';
import { type DiverState, useDiver } from '../diver/useDiver';
import { DivedLine, YourDives } from './YourDives';

vi.mock('../diver/useDiver', () => ({ useDiver: vi.fn() }));

const PLACE = { path: '/site/kelpstone-0000000000a1', name: 'Kelpstone' };
const diveOf = (n: number): MyDive => ({ id: `d${n}`, path: `/app/dive/d${n}`, date: `${n} May 2026`, about: `#${n} · 42 min`, depth: '29.6 m', band: 4 });
const here = (dives: MyDive[]): DiverState => ({
  state: 'here',
  diver: { user: 'anna', at: () => dives.length, divesAt: () => dives, last: () => dives[0]?.date ?? null } satisfies Diver,
});
const many = (n: number) => here(Array.from({ length: n }, (_, at) => diveOf(n - at)));

describe('a diver’s own dives on a site’s page (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  const show = (its: DiverState) =>
    act(async () => {
      vi.mocked(useDiver).mockReturnValue(its);
      root.render(createElement('div', null, createElement(DivedLine, { key: 1, place: PLACE }), createElement(YourDives, { key: 2, place: PLACE })));
    });
  const line = () => ground.querySelector('.panel-dived');
  const rows = () => [...ground.querySelectorAll('.places a')];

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

  it.each([
    [1, 'You dived here once, on 1 May 2026'],
    [2, 'You dived here twice, last on 2 May 2026'],
    [3, 'You dived here 3 times, last on 3 May 2026'],
  ])('says in the panel how often and when last, and leads to them: %i', async (n, words) => {
    await show(many(n));
    const link = line()?.querySelector('a');
    expect(link?.textContent).toBe(words);
    expect(ground.querySelector(link?.getAttribute('href') ?? '')?.querySelector('h2')?.textContent).toBe('Your dives here');
  });

  it('lists them, each the way to it in the app, its depth in the depth’s colour', async () => {
    await show(here([diveOf(3), { ...diveOf(2), depth: null, band: null }]));
    expect(rows().map((row) => [row.getAttribute('href'), row.textContent])).toEqual([
      ['/app/dive/d3', '3 May 2026#3 · 42 min29.6 m'],
      ['/app/dive/d2', '2 May 2026#2 · 42 min'],
    ]);
    expect(ground.querySelectorAll('.dive-depth')).toHaveLength(1);
    expect(ground.querySelector('.dive-depth')?.className).toBe('dive-depth depth-4');
  });

  it('shows five, and the rest at a press, with the focus on the first of them', async () => {
    await show(many(5));
    expect(ground.querySelector('button')).toBeNull();
    await show(many(12));
    expect(rows()).toHaveLength(5);
    const button = ground.querySelector('button');
    expect(button?.textContent).toBe('All 12 dives here');
    await act(async () => button?.click());
    expect(rows()).toHaveLength(12);
    expect(ground.querySelector('button')).toBeNull();
    expect(document.activeElement).toBe(rows()[5]);
  });

  it('keeps the line’s room from before the dives come, and when there are none here', async () => {
    await show({ state: 'reading', diver: null });
    expect(line()?.textContent).toBe('');
    expect(ground.querySelector('section')).toBeNull();
    await show(here([]));
    expect(line()?.textContent).toBe('');
    expect(ground.querySelector('section')).toBeNull();
  });

  it('keeps no room on a page opened when they were here already', async () => {
    await show(here([]));
    expect(line()).toBeNull();
  });

  it('says so when they did not come', async () => {
    await show({ state: 'failed', diver: null });
    expect(ground.querySelector('section')?.textContent).toBe('Your dives hereYour dives could not be loaded.');
  });

  it('is nothing at all to somebody who is not signed in', async () => {
    await show({ state: 'none', diver: null });
    expect(ground.querySelector('section')).toBeNull();
    // Hidden by the style sheet: the same page goes to everybody.
    expect(line()?.className).toContain('signed-in-only');
  });
});
