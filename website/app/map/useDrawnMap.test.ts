// @vitest-environment happy-dom
import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadAnew } from '../loadAnew';
import { Hopeless, script } from '../untilItComes';
import { useDrawnMap } from './useDrawnMap';

vi.mock('../loadAnew', () => ({ loadAnew: vi.fn() }));

describe('a map that does not come at once (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  const draw = vi.fn<(element: HTMLElement, look: { signal: AbortSignal }) => Promise<string>>();
  function Page() {
    const canvas = useRef<HTMLDivElement>(null);
    const { state } = useDrawnMap(canvas, draw);
    return createElement('div', null, createElement('output', null, state), createElement('div', { ref: canvas }));
  }
  const state = () => ground.querySelector('output')?.textContent;
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const open = () => act(async () => root.render(createElement(Page)));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
    draw.mockReset();
    vi.mocked(loadAnew).mockReset();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    ground.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is drawn at the second try, with nothing said in between', async () => {
    draw.mockRejectedValueOnce(new Error('reset')).mockResolvedValue('map');
    await open();
    await pass(500);
    expect(state()).toBe('waiting');
    await pass(600);
    expect(state()).toBe('drawn');
  });

  it('says so after three, and is drawn when the connection is back', async () => {
    draw.mockRejectedValue(new Error('reset'));
    await open();
    await pass(5_000);
    expect(state()).toBe('failed');
    let come = (_map: string) => {};
    draw.mockReturnValue(new Promise((done) => (come = done)));
    window.dispatchEvent(new Event('online'));
    await pass(1_000);
    // What is said stays until there is a map in its place.
    expect(state()).toBe('failed');
    come('map');
    await pass(0);
    expect(state()).toBe('drawn');
  });

  it('says so after ten seconds, and still takes its place when it comes later', async () => {
    draw.mockImplementation(() => new Promise((done) => setTimeout(() => done('map'), 12_000)));
    await open();
    await pass(9_900);
    expect(state()).toBe('waiting');
    await pass(200);
    expect(state()).toBe('failed');
    await pass(2_000);
    expect(state()).toBe('drawn');
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('is not said to have failed ten seconds after it was drawn', async () => {
    draw.mockResolvedValue('map');
    await open();
    await pass(60_000);
    expect(state()).toBe('drawn');
  });

  it('loads its page anew when its script did not come', async () => {
    draw.mockImplementation(() => script(() => Promise.reject(new TypeError('no module'))));
    await open();
    await pass(0);
    expect([state(), draw.mock.calls.length]).toEqual(['waiting', 1]);
    vi.mocked(loadAnew).mock.calls[0]![0].failed();
    await pass(0);
    expect(state()).toBe('failed');
  });

  it('says so at once where no map can be drawn', async () => {
    draw.mockRejectedValue(new Hopeless('no WebGL'));
    await open();
    await pass(0);
    expect([state(), draw.mock.calls.length, vi.mocked(loadAnew).mock.calls.length]).toEqual(['failed', 1, 0]);
  });
});
