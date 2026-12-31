// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadAnew } from './loadAnew';

describe('a page that loads itself anew (#181)', () => {
  const reload = vi.fn();
  const failed = vi.fn();
  const ask = vi.fn<typeof fetch>();
  let leave: AbortController;
  const anew = () => {
    void loadAnew({ signal: leave.signal, failed });
    return vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    leave = new AbortController();
    vi.stubGlobal('fetch', ask.mockReset().mockImplementation(async () => new Response('the page')));
    vi.spyOn(window.location, 'reload').mockImplementation(reload.mockReset());
    failed.mockReset();
  });
  afterEach(() => {
    leave.abort();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('does so once, and says so when that did not help', async () => {
    await anew();
    expect([reload.mock.calls.length, failed.mock.calls.length]).toEqual([1, 0]);
    vi.advanceTimersByTime(20_000);
    await anew();
    expect([reload.mock.calls.length, failed.mock.calls.length]).toEqual([1, 1]);
  });

  it('may do so another time, for another trouble', async () => {
    await anew();
    vi.advanceTimersByTime(60_001);
    await anew();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('keeps the page somebody reads while there is none to load, and does so when there is', async () => {
    ask.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(new Response('', { status: 503 }));
    await anew();
    expect([reload.mock.calls.length, failed.mock.calls.length]).toEqual([0, 1]);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not once its page was left', async () => {
    let answer = (_page: Response) => {};
    ask.mockReturnValue(new Promise((done) => (answer = done)));
    await anew();
    leave.abort();
    answer(new Response('the page'));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not where it could not remember that it did', async () => {
    const denied = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    await anew();
    expect(denied).toHaveBeenCalled();
    expect([reload.mock.calls.length, failed.mock.calls.length]).toEqual([0, 1]);
  });
});
