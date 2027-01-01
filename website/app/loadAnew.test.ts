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

  // A file that hangs fails after a minute or five, and that is no other trouble.
  it('does not do so again for one that takes minutes to fail', async () => {
    for (let times = 0; times < 4; times += 1) {
      await anew();
      vi.advanceTimersByTime(62_000);
    }
    expect([reload.mock.calls.length, failed.mock.calls.length]).toEqual([1, 3]);
  });

  it('may do so another time, for another trouble', async () => {
    await anew();
    vi.advanceTimersByTime(600_001);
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
  const ours = (file: string) => `${window.location.origin}/assets/${file}`;
  const missing = (tag: 'script' | 'link' | 'img', more: object) => {
    const element = document.head.appendChild(document.createElement(tag));
    // Over its own, so that nothing is asked for: the error is made here.
    for (const [name, value] of Object.entries(more)) Object.defineProperty(element, name, { value });
    element.dispatchEvent(new Event('error'));
    element.remove();
  };
  const script = (src = ours('root-1.js')) => missing('script', { src });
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
    script();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(reload).toHaveBeenCalledTimes(1);
    script();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(['Failed to fetch dynamically imported module: ', 'error loading dynamically imported module: '])('is, when it is the one that starts the rest: %s', async (message) => {
    refused(message + ours('entry.client-1.js'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is, when it is the one that starts the rest, in Safari', async () => {
    refused('Importing a module script failed.');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  // As React Router writes it: the error is told of the script in the page, and not of the file.
  it('is, when a script in the page asks for it', async () => {
    missing('script', { src: '', text: 'import "/assets/manifest-1.js";\nimport * as route0 from "/assets/root-1.js";' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is, when it has no looks', async () => {
    missing('link', { rel: 'stylesheet', href: ours('root-1.css') });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is not for a picture, a mistake in a script or a request of its own that failed', async () => {
    missing('img', { src: ours('share-1.png') });
    missing('link', { rel: 'icon', href: ours('favicon-1.png') });
    window.dispatchEvent(new ErrorEvent('error', { message: 'x is undefined' }));
    for (const message of ['Failed to fetch', "Cannot find module 'x'"]) refused(message);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ask).not.toHaveBeenCalled();
  });

  // Somebody may be writing in the page.
  it('is not for what a browser’s extension puts in', async () => {
    for (const src of ['chrome-extension://abc/inject.js', 'https://example.com/assets/x.js']) script(src);
    missing('script', { src: '', text: 'import "https://example.com/x.js"' });
    missing('link', { rel: 'stylesheet', href: 'https://example.com/x.css' });
    refused('Failed to fetch dynamically imported module: chrome-extension://abc/inject.js');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ask).not.toHaveBeenCalled();
  });

  // Somebody reads it by then, or writes in it.
  it('is not when it fails long after the page was opened', async () => {
    const opened = vi.spyOn(performance, 'now').mockReturnValue(21_000);
    script();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ask).not.toHaveBeenCalled();
    opened.mockReturnValue(19_000);
    script();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is not while there is no page to load', async () => {
    ask.mockRejectedValue(new TypeError('Failed to fetch'));
    script();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reload).not.toHaveBeenCalled();
  });
});
