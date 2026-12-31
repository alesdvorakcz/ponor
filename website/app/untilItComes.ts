import { afterSeenFor } from './map/whileSeen';

/** How long after a failure the next try comes. After the last of them it is said that it did not come. */
const AGAIN_AFTER_MS = [1_000, 3_000];
/** How long somebody looks at an empty place before it says so. */
const LONGEST_SILENCE_MS = 10_000;

/** What did not come, and would not at another try. */
export class Hopeless extends Error {}

/**
 * A script that did not come. A browser remembers that of its address for as long as the page stands, and
 * does not even ask again (tried in Chrome's engine and in Safari's), so another try is another page.
 */
export class MissingScript extends Hopeless {}

/** `import()`, with a failure that says it is one of a script. */
export async function script<T>(bring: () => Promise<T>): Promise<T> {
  try {
    return await bring();
  } catch (error) {
    throw new MissingScript(String(error));
  }
}

/** Waits for a reason to think it would come now: the connection is back, or somebody is back at the page. */
export const anotherChance = (signal: AbortSignal) =>
  new Promise<void>((go) => {
    if (signal.aborted) return;
    const stop = () => {
      window.removeEventListener('online', hear);
      document.removeEventListener('visibilitychange', hear);
      signal.removeEventListener('abort', stop);
    };
    const hear = () => {
      if (document.hidden) return;
      stop();
      go();
    };
    window.addEventListener('online', hear);
    document.addEventListener('visibilitychange', hear);
    signal.addEventListener('abort', stop);
  });

/** Fails with the reason `signal` ends for. */
const ended = (signal: AbortSignal) => new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(signal.reason as Error), { once: true }));

/**
 * Does `work` until it succeeds. **One request that fails is not news** (#181): a phone changes networks, a
 * server restarts, and the next try a second later would do. `failed` is called when three in a row did
 * not, or when ten seconds brought nothing. What comes after that is still answered with, and at the next
 * chance it is asked for again, by a try of its own if the last one hangs: each has a signal, which ends
 * when it is let go of, and that of the one that succeeded with `signal`. `anew` says it is not the first.
 *
 * There is no answer once `signal` ends, and none where another try is of no use (`Hopeless`).
 */
export async function untilItComes<T>(work: (signal: AbortSignal, anew: boolean) => Promise<T>, { signal, failed }: { signal: AbortSignal; failed: () => void }): Promise<T> {
  let tell = () => {};
  const told = new Promise<void>((over) => (tell = over));
  const forget = afterSeenFor(document, LONGEST_SILENCE_MS, () => {
    failed();
    tell();
  });
  signal.addEventListener('abort', forget);
  try {
    for (let tries = 0, anew = false; ; anew = true) {
      const one = new AbortController();
      const end = () => one.abort(signal.reason);
      signal.addEventListener('abort', end);
      const over = new AbortController();
      void told.then(() => anotherChance(over.signal)).then(() => one.abort(new Error('Let go of, for another try')));
      try {
        return await Promise.race([work(one.signal, anew), ended(one.signal)]);
      } catch (error) {
        signal.throwIfAborted();
        signal.removeEventListener('abort', end);
        console.error(error);
        if (error instanceof Hopeless) throw error;
      } finally {
        over.abort();
      }
      if (one.signal.aborted) tries = 0;
      else if (tries < AGAIN_AFTER_MS.length) await new Promise((up) => setTimeout(up, AGAIN_AFTER_MS[tries++]));
      else {
        tries = 0;
        failed();
        await anotherChance(signal);
      }
      signal.throwIfAborted();
    }
  } finally {
    forget();
    signal.removeEventListener('abort', forget);
  }
}
