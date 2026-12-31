// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openMap } from './baseMap.client';

type Heard = (event?: unknown) => void;
const { maps, FakeMap } = vi.hoisted(() => {
  const made: InstanceType<typeof Fake>[] = [];
  class Fake {
    heard = new Map<string, Set<Heard>>();
    sources = new Set<string>();
    loaded = new Set<string>();
    remove = vi.fn();
    touchZoomRotate = { disableRotation() {} };
    keyboard = { disableRotation() {} };
    constructor() {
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
  return { maps: made, FakeMap: Fake };
});
vi.mock('maplibre-gl', () => ({ Map: FakeMap, setWorkerUrl: () => {} }));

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

  it('is with a square missing', async () => {
    const map = open();
    map.tell('style.load');
    map.tell('error', { error: new Error('a square') });
    map.tell('load');
    await pass(0);
    expect(answered).toHaveBeenCalledWith('drawn');
  });
});
