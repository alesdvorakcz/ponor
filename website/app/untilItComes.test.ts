// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Hopeless, MissingScript, script, untilItComes } from './untilItComes';

describe('what is asked for until it comes (#181)', () => {
  let leave: AbortController;
  const failed = vi.fn();
  const came = vi.fn();
  /** Fails so many times, then comes. */
  const after = (failures: number) => {
    let left = failures;
    return vi.fn(async () => {
      if (left-- > 0) throw new Error('not this time');
      return 'here';
    });
  };
  const ask = (work: () => Promise<string>) => void untilItComes(work, { signal: leave.signal, failed }).then(came, () => {});
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    leave = new AbortController();
  });
  afterEach(() => {
    leave.abort();
    vi.useRealTimers();
    vi.restoreAllMocks();
    failed.mockReset();
    came.mockReset();
  });

  it('is asked for again after one failure, and nobody is told', async () => {
    const work = after(1);
    ask(work);
    await pass(999);
    expect(work).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(came).toHaveBeenCalledWith('here');
    expect(failed).not.toHaveBeenCalled();
  });

  it('says why each time, for whoever looks into it', async () => {
    ask(after(1));
    await pass(0);
    expect(console.error).toHaveBeenCalledWith(new Error('not this time'));
  });

  it('is given up after three, and asked for again when the connection is back', async () => {
    const work = after(4);
    ask(work);
    await pass(4_000);
    expect(work).toHaveBeenCalledTimes(3);
    expect(failed).toHaveBeenCalledOnce();
    await pass(600_000);
    expect(work).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new Event('online'));
    await pass(1_000);
    expect(came).toHaveBeenCalledWith('here');
  });

  it('is asked for again when somebody comes back to the page, not when they leave it', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const work = after(3);
    ask(work);
    await pass(4_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(0);
    expect(work).toHaveBeenCalledTimes(3);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(0);
    expect(came).toHaveBeenCalledWith('here');
  });

  it('is told of after ten seconds with nothing, and still answered with when it comes', async () => {
    ask(() => new Promise((done) => setTimeout(() => done('late'), 12_000)));
    await pass(9_999);
    expect(failed).not.toHaveBeenCalled();
    await pass(1);
    expect(failed).toHaveBeenCalledOnce();
    await pass(2_000);
    expect(came).toHaveBeenCalledWith('late');
  });

  it('is let go of and asked for anew at the next chance, when it was told of and still has not come', async () => {
    const tries: AbortSignal[] = [];
    const work = vi.fn((one: AbortSignal, _anew: boolean) => {
      tries.push(one);
      return tries.length === 1 ? new Promise<string>(() => {}) : Promise.resolve('here');
    });
    void untilItComes(work, { signal: leave.signal, failed }).then(came);
    await pass(5_000);
    window.dispatchEvent(new Event('online'));
    await pass(5_000);
    expect(work).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('online'));
    await pass(0);
    expect(work.mock.calls.map(([, anew]) => anew)).toEqual([false, true]);
    expect(came).toHaveBeenCalledWith('here');
    // What came is kept until the page is left, whatever chances come after it.
    window.dispatchEvent(new Event('online'));
    await pass(0);
    expect(tries.map((one) => one.aborted)).toEqual([true, false]);
    leave.abort();
    expect(tries[1]!.aborted).toBe(true);
  });

  it('is asked for once when there is no hope in another try', async () => {
    const work = vi.fn(() => Promise.reject(new Hopeless('no WebGL')));
    await expect(untilItComes(work, { signal: leave.signal, failed })).rejects.toBeInstanceOf(Hopeless);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('is not asked for once nobody wants it, between two tries or after the last', async () => {
    for (const ms of [500, 4_000]) {
      const work = after(9);
      leave = new AbortController();
      ask(work);
      await pass(ms);
      const asked = work.mock.calls.length;
      leave.abort();
      window.dispatchEvent(new Event('online'));
      await pass(60_000);
      expect(work).toHaveBeenCalledTimes(asked);
    }
    expect(came).not.toHaveBeenCalled();
  });

  it('is not asked for again when it is a script: the browser remembers one that did not come', async () => {
    const work = vi.fn(() => script(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))));
    const refused = untilItComes(work, { signal: leave.signal, failed });
    await expect(refused).rejects.toBeInstanceOf(MissingScript);
    expect(work).toHaveBeenCalledTimes(1);
  });
});
