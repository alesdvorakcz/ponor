// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { session } from '../../test/fakeDiver';
import { sessionKey } from '../session';
import type { Diver } from './diver';
import { readDives } from './readDives';
import { lookForDiver, useDiver, watchDiver } from './useDiver';

vi.mock('./readDives', () => ({ readDives: vi.fn() }));

const WHERE = { url: 'https://diver.supabase.co', key: 'public' };
const KEY = sessionKey(WHERE.url);
const diver = (user: string): Diver => ({ user, at: () => 1, divesAt: () => [], last: () => null });
/** An answer that comes when the test says so. */
function later() {
  let come: (its: Diver | null) => void = () => {};
  let fail: (error: Error) => void = () => {};
  vi.mocked(readDives).mockReturnValueOnce(new Promise((yes, no) => ([come, fail] = [yes, no])));
  return { come: (its: Diver | null) => act(async () => come(its)), fail: () => act(async () => fail(new Error('no'))) };
}

describe('who is signed in, for every part of a page (#181)', () => {
  let ground: HTMLElement;
  let root: Root;
  let stop: () => void;
  function Page() {
    const { state, diver } = useDiver();
    return createElement('output', null, `${state} ${diver?.user ?? ''}`.trim());
  }
  const said = () => ground.textContent;
  const open = async () => {
    await act(async () => root.render(createElement(Page)));
    await act(async () => void (stop = watchDiver(WHERE)));
  };
  const signIn = (user: string) => localStorage.setItem(KEY, JSON.stringify(session(user)));
  const elsewhere = (key: string | null = KEY) => act(async () => void window.dispatchEvent(Object.assign(new Event('storage'), { key })));
  const signedIn = () => document.documentElement.classList.contains('signed-in');

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    document.documentElement.className = '';
    vi.mocked(readDives).mockReset();
    ground = document.body.appendChild(document.createElement('div'));
    root = createRoot(ground);
    stop = () => {};
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    stop();
    ground.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is nobody without a session, and nothing is asked', async () => {
    await open();
    expect(said()).toBe('none');
    expect(readDives).not.toHaveBeenCalled();
  });

  it('is read once for a visit, however many parts and pages want it', async () => {
    signIn('anna');
    const answer = later();
    await open();
    expect(said()).toBe('reading');
    await answer.come(diver('anna'));
    expect(said()).toBe('here anna');
    await act(async () => lookForDiver());
    await act(async () => root.render(createElement('div', null, createElement(Page), createElement(Page))));
    expect(readDives).toHaveBeenCalledTimes(1);
  });

  it('is not read for a page that says nothing of it', async () => {
    signIn('anna');
    await act(async () => void (stop = watchDiver(WHERE)));
    expect(readDives).not.toHaveBeenCalled();
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    await act(async () => root.render(createElement(Page)));
    await vi.waitFor(() => expect(said()).toBe('here anna'));
  });

  it('is gone the moment they sign out in another tab', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    await open();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    document.documentElement.classList.add('signed-in');
    localStorage.removeItem(KEY);
    await elsewhere();
    expect(said()).toBe('none');
    expect(signedIn()).toBe(false);
  });

  it('is gone when the browser’s store is emptied', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    await open();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    localStorage.clear();
    await elsewhere(null);
    expect(said()).toBe('none');
  });

  it('does not take an answer that comes after they have gone', async () => {
    signIn('anna');
    const answer = later();
    await open();
    localStorage.removeItem(KEY);
    await elsewhere();
    expect(vi.mocked(readDives).mock.calls[0]?.[1].aborted).toBe(true);
    await answer.come(diver('anna'));
    expect(said()).toBe('none');
  });

  it('is somebody else once somebody else has signed in, and never the two at once', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValueOnce(diver('anna'));
    await open();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    const answer = later();
    signIn('ben');
    await elsewhere();
    expect(said()).toBe('reading');
    await answer.come(diver('ben'));
    expect(said()).toBe('here ben');
  });

  it('is asked for again when the answer is somebody else’s than it was asked for', async () => {
    signIn('anna');
    const first = later();
    await open();
    // The word of the change has not come yet.
    signIn('ben');
    const second = later();
    await first.come(diver('ben'));
    expect(said()).toBe('reading');
    await second.come(diver('ben'));
    expect(said()).toBe('here ben');
  });

  it('stays when another tab only renews the session', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    await open();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    signIn('anna');
    await elsewhere();
    await elsewhere('something else');
    expect(said()).toBe('here anna');
    expect(readDives).toHaveBeenCalledTimes(1);
  });

  it('is somebody who has signed in since the page was opened', async () => {
    await open();
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    signIn('anna');
    await elsewhere();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    expect(signedIn()).toBe(true);
  });

  /** Back from the app, where a dive may have been logged meanwhile: a browser can bring the page as it stood. */
  it('is read again when the browser brings the page back, and stands meanwhile', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValueOnce(diver('anna'));
    await open();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    const back = (persisted: boolean) => act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })));
    await back(false);
    expect(readDives).toHaveBeenCalledTimes(1);
    const answer = later();
    await back(true);
    expect(readDives).toHaveBeenCalledTimes(2);
    expect(said()).toBe('here anna');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(readDives).mockRejectedValue(new Error('down'));
    await answer.fail();
    expect(said()).toBe('here anna');
  });

  it('is nobody, and not asked for again, when the session turns out to be over', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValue(null);
    await open();
    await vi.waitFor(() => expect(said()).toBe('none'));
    await act(async () => lookForDiver());
    expect(readDives).toHaveBeenCalledTimes(1);
  });

  it('never leaves the first one’s dives up while the second one’s are read, whatever comes first', async () => {
    signIn('anna');
    vi.mocked(readDives).mockResolvedValueOnce(diver('anna'));
    await open();
    await vi.waitFor(() => expect(said()).toBe('here anna'));
    const again = later();
    await act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
    signIn('ben');
    later();
    await again.come(diver('ben'));
    expect(said()).toBe('reading');
  });

  /** A weak signal: the browser says nothing when it is better. */
  it('is asked for again on the next page after it did not come, and the try before is let go of', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    signIn('anna');
    vi.mocked(readDives).mockRejectedValue(new Error('down'));
    await open();
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    expect(said()).toBe('failed');
    const asked = vi.mocked(readDives).mock.calls.length;
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    await act(async () => lookForDiver());
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(said()).toBe('here anna');
    await act(async () => void window.dispatchEvent(new Event('online')));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(readDives).toHaveBeenCalledTimes(asked + 1);
    vi.useRealTimers();
  });

  /** Ten seconds without an answer are said, and the answer is taken when it comes. */
  describe('on a slow connection', () => {
    const SLOW = 11_500;
    const slowly = () => vi.mocked(readDives).mockImplementation(() => new Promise((come) => setTimeout(() => come(diver('anna')), SLOW)));
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('is not asked for again once it has come, however late', async () => {
      signIn('anna');
      slowly();
      await open();
      await act(() => vi.advanceTimersByTimeAsync(10_100));
      expect(said()).toBe('failed');
      await act(() => vi.advanceTimersByTimeAsync(SLOW));
      expect(said()).toBe('here anna');
      await act(async () => lookForDiver());
      expect(readDives).toHaveBeenCalledTimes(1);
    });

    it('is waited for over the next page, and not begun anew there', async () => {
      signIn('anna');
      slowly();
      await open();
      await act(() => vi.advanceTimersByTimeAsync(10_500));
      await act(async () => lookForDiver());
      await act(() => vi.advanceTimersByTimeAsync(1_100));
      expect(said()).toBe('here anna');
      expect(readDives).toHaveBeenCalledTimes(1);
    });

    it('is begun anew on a page long after, when the answer never comes', async () => {
      signIn('anna');
      vi.mocked(readDives).mockReturnValue(new Promise(() => {}));
      await open();
      await act(() => vi.advanceTimersByTimeAsync(31_000));
      vi.mocked(readDives).mockResolvedValue(diver('anna'));
      await act(async () => lookForDiver());
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(said()).toBe('here anna');
    });
  });

  /** The map page has no list before the file of all sites is here, and a page of words has none at all. */
  describe('on a page whose parts come after it', () => {
    const noPart = () => act(async () => root.render(createElement('div')));
    const part = () => act(async () => root.render(createElement(Page)));
    const back = () => act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));

    it('is asked for again by the first of them, after it did not come on the page before', async () => {
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      signIn('anna');
      vi.mocked(readDives).mockRejectedValue(new Error('down'));
      await open();
      await act(() => vi.advanceTimersByTimeAsync(4_100));
      expect(said()).toBe('failed');
      const asked = vi.mocked(readDives).mock.calls.length;
      await noPart();
      await act(async () => lookForDiver());
      vi.mocked(readDives).mockResolvedValue(diver('anna'));
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(readDives).toHaveBeenCalledTimes(asked);
      await part();
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(said()).toBe('here anna');
      vi.useRealTimers();
    });

    it('is asked for again after a page without one was brought back, and never stays for somebody else', async () => {
      signIn('anna');
      vi.mocked(readDives).mockResolvedValueOnce(diver('anna'));
      await open();
      await vi.waitFor(() => expect(said()).toBe('here anna'));
      await noPart();
      await back();
      expect(readDives).toHaveBeenCalledTimes(1);
      const again = later();
      await part();
      expect(readDives).toHaveBeenCalledTimes(2);
      expect(said()).toBe('here anna');
      await again.come(diver('anna'));

      await noPart();
      await back();
      later();
      signIn('ben');
      await part();
      expect(said()).toBe('reading');
    });
  });

  it('is not asked for again by a part that comes onto a page which says they did not come', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    signIn('anna');
    vi.mocked(readDives).mockRejectedValue(new Error('down'));
    await open();
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    const asked = vi.mocked(readDives).mock.calls.length;
    await act(async () => root.render(createElement('div', null, createElement(Page), createElement(Page))));
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(said()).toBe('failedfailed');
    expect(readDives).toHaveBeenCalledTimes(asked);
    vi.useRealTimers();
  });

  it('says that the dives did not come after three tries, and takes them when they do', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    signIn('anna');
    vi.mocked(readDives).mockRejectedValue(new Error('down'));
    await open();
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    expect(said()).toBe('failed');
    vi.mocked(readDives).mockResolvedValue(diver('anna'));
    await act(async () => void window.dispatchEvent(new Event('online')));
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(said()).toBe('here anna');
    vi.useRealTimers();
  });
});
