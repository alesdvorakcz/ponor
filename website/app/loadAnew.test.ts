// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadAnew } from './loadAnew';

describe('a page that loads itself anew (#181)', () => {
  const reload = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    vi.spyOn(window.location, 'reload').mockImplementation(reload);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    reload.mockReset();
  });

  it('does so once, and not again when that did not help', () => {
    expect(loadAnew()).toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(loadAnew()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('may do so another time, for another trouble', () => {
    loadAnew();
    vi.advanceTimersByTime(60_001);
    expect(loadAnew()).toBe(true);
  });

  it('does not where it could not remember that it did', () => {
    const denied = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(loadAnew()).toBe(false);
    expect(denied).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
