import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterSeenFor } from './whileSeen';

class Page extends EventTarget {
  constructor(public hidden: boolean) {
    super();
  }
  turn(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

describe('time counted while the page is in front (#181)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is up after that long in front', () => {
    const done = vi.fn();
    afterSeenFor(new Page(false), 10_000, done);
    vi.advanceTimersByTime(9_999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledOnce();
  });

  it('does not run in a tab opened behind, however long it waits there', () => {
    const page = new Page(true);
    const done = vi.fn();
    afterSeenFor(page, 0, done);
    vi.advanceTimersByTime(3_600_000);
    expect(done).not.toHaveBeenCalled();
    page.turn(false);
    vi.advanceTimersByTime(0);
    expect(done).toHaveBeenCalledOnce();
  });

  it('stands still while the tab is left, and goes on from there', () => {
    const page = new Page(false);
    const done = vi.fn();
    afterSeenFor(page, 10_000, done);
    vi.advanceTimersByTime(4_000);
    page.turn(true);
    vi.advanceTimersByTime(60_000);
    page.turn(false);
    vi.advanceTimersByTime(5_999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledOnce();
    page.turn(true);
    page.turn(false);
    vi.advanceTimersByTime(60_000);
    expect(done).toHaveBeenCalledOnce();
  });

  it('is forgotten when nobody waits for it any more, seen or not', () => {
    for (const hidden of [true, false]) {
      const page = new Page(hidden);
      const done = vi.fn();
      afterSeenFor(page, 100, done)();
      page.turn(false);
      vi.advanceTimersByTime(1_000);
      expect(done).not.toHaveBeenCalled();
    }
  });
});
