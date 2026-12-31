// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Hopeless } from '../untilItComes';
import { openMap, WORKER_DEAD } from './baseMap.client';

type Heard = (event?: unknown) => void;
const { maps, FakeMap, NoGraphics, computer } = vi.hoisted(() => {
  class NoGraphics extends Error {}
  /** What the computer the map is opened on can do. */
  const computer = { draws: true };
  const made: InstanceType<typeof Fake>[] = [];
  class Fake {
    heard = new Map<string, Set<Heard>>();
    sources = new Set<string>();
    loaded = new Set<string>();
    remove = vi.fn();
    touchZoomRotate = { disableRotation() {} };
    keyboard = { disableRotation() {} };
    constructor() {
      if (!computer.draws) throw new NoGraphics('no WebGL');
      made.push(this);
    }
    on(what: string, hear: Heard) {
      this.heard.set(what, (this.heard.get(what) ?? new Set()).add(hear));
    }
    once(what: string, hear: Heard) {
      this.on(what, hear);
    }
    tell(what: string, event: unknown = {}) {
      for (const hear of this.heard.get(what) ?? []) hear(event);
    }
    getStyle = () => ({ layers: [] });
    addSource = (id: string) => void this.sources.add(id);
    getSource = (id: string) => (this.sources.has(id) ? {} : undefined);
    isSourceLoaded = (id: string) => this.loaded.has(id);
  }
  return { maps: made, FakeMap: Fake, NoGraphics, computer };
});
vi.mock('maplibre-gl', () => ({ Map: FakeMap, setWorkerUrl: () => {}, GPUInitializationError: NoGraphics }));

describe('when a map is there (#181)', () => {
  const answered = vi.fn();
  let leave: AbortController;
  const open = () => {
    leave = new AbortController();
    openMap(document.createElement('div'), { title: 'x', dark: false, pageScrolls: false, signal: leave.signal, aim: () => {}, dress: (map) => void map.addSource('places', {} as never) }).then(
      () => answered('drawn'),
      (error: Error) => answered(error.message),
    );
    return maps.at(-1)!;
  };
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    answered.mockReset();
  });
  afterEach(() => {
    leave.abort();
    vi.useRealTimers();
  });

  it('is once everything on it is', async () => {
    const map = open();
    map.tell('style.load');
    await pass(100);
    expect(answered).not.toHaveBeenCalled();
    map.tell('load');
    await pass(0);
    expect(answered).toHaveBeenCalledWith('drawn');
  });

  it('is three seconds after its marks are on it, though a name or a square is still to come', async () => {
    const map = open();
    map.tell('style.load');
    map.loaded.add('places');
    map.tell('sourcedata');
    await pass(2_000);
    map.tell('sourcedata');
    await pass(999);
    expect(answered).not.toHaveBeenCalled();
    await pass(1);
    expect(answered).toHaveBeenCalledWith('drawn');
    expect(map.remove).not.toHaveBeenCalled();
  });

  it('is not while its marks are not, and is not given up for being late', async () => {
    const map = open();
    map.tell('sourcedata');
    map.tell('style.load');
    map.tell('sourcedata');
    await pass(60_000);
    expect(answered).not.toHaveBeenCalled();
    expect(map.remove).not.toHaveBeenCalled();
  });

  it('is not without its style, and is taken away', async () => {
    const map = open();
    map.tell('error', { error: new Error('503') });
    await pass(0);
    expect(answered).toHaveBeenCalledWith('503');
    expect(map.remove).toHaveBeenCalledOnce();
  });

  it('is refused when its worker did not come, before the style or after it, and is taken away', async () => {
    for (const styled of [false, true]) {
      answered.mockReset();
      const map = open();
      if (styled) map.tell('style.load');
      map.tell('error', { error: new Error(`${WORKER_DEAD}. Check that the worker URL is correct.`) });
      await pass(0);
      expect(answered).toHaveBeenCalledWith(expect.stringContaining(WORKER_DEAD));
      expect(map.remove).toHaveBeenCalledOnce();
    }
  });

  it('knows a dead worker by the words MapLibre says it in', () => {
    expect(readFileSync('node_modules/maplibre-gl/dist/maplibre-gl.mjs', 'utf8')).toContain(WORKER_DEAD);
  });

  it('is hopeless where nothing can be drawn', async () => {
    computer.draws = false;
    leave = new AbortController();
    const map = openMap(document.createElement('div'), { title: 'x', dark: false, pageScrolls: false, signal: leave.signal, aim: () => {}, dress: () => {} });
    await expect(map).rejects.toBeInstanceOf(Hopeless);
    computer.draws = true;
  });

  it('leaves nothing listening for its end once it was refused', async () => {
    const map = open();
    const taken = vi.spyOn(leave.signal, 'removeEventListener');
    map.tell('error', { error: new Error('503') });
    await pass(0);
    expect(taken).toHaveBeenCalledTimes(2);
  });

  it('is with a square missing', async () => {
    const map = open();
    map.tell('style.load');
    map.tell('error', { error: new Error('a square') });
    map.tell('load');
    await pass(0);
    expect(answered).toHaveBeenCalledWith('drawn');
  });
});
