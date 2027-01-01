// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadAnew, loadsAnew } from './loadAnew';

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

/** In the middle of a deploy a new page can name a file that is not everywhere yet, and then nothing of ours starts. */
describe('a page whose own script does not come (#181)', () => {
  const reload = vi.fn();
  const ask = vi.fn<typeof fetch>();
  const heard: [string, EventListener, boolean | undefined][] = [];
  /** As the page's head runs it. What it listens with is taken away again. */
  const run = () => {
    const listen = window.addEventListener.bind(window);
    vi.stubGlobal('addEventListener', (type: string, hear: EventListener, early?: boolean) => {
      heard.push([type, hear, early]);
      listen(type, hear, early);
    });
    new Function(loadsAnew)();
  };
  const missing = (tag: string, more = {}) => {
    const element = document.head.appendChild(Object.assign(document.createElement(tag), more));
    element.dispatchEvent(new Event('error'));
    element.remove();
  };
  const refused = (message: string) => window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new TypeError(message) }));

  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    vi.stubGlobal('fetch', ask.mockReset().mockImplementation(async () => new Response('the page')));
    vi.spyOn(window.location, 'reload').mockImplementation(reload.mockReset());
    run();
  });
  afterEach(() => {
    for (const [type, hear, early] of heard.splice(0)) window.removeEventListener(type, hear, early);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is loaded anew after a moment, and once', async () => {
    missing('script');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(reload).toHaveBeenCalledTimes(1);
    missing('script');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(['Failed to fetch dynamically imported module: /assets/entry.client-x.js', 'error loading dynamically imported module', 'Importing a module script failed.'])('is, when it is the one that starts the rest: %s', async (message) => {
    refused(message);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is, when it has no looks', async () => {
    missing('link', { rel: 'stylesheet' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is not for a picture, a mistake in a script or a request of its own that failed', async () => {
    missing('img');
    missing('link', { rel: 'icon' });
    window.dispatchEvent(new ErrorEvent('error', { message: 'x is undefined' }));
    refused('Failed to fetch');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ask).not.toHaveBeenCalled();
  });

  it('is not while there is no page to load', async () => {
    ask.mockRejectedValue(new TypeError('Failed to fetch'));
    missing('script');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).not.toHaveBeenCalled();
  });
});
