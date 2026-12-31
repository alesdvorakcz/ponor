import { afterSeenFor } from './map/whileSeen';

/** How long after a failure the next try comes. After the last of them it is said that it did not come. */
const AGAIN_AFTER_MS = [1_000, 3_000];
/** How long somebody looks at an empty place before it says so. */
const LONGEST_SILENCE_MS = 10_000;

/**
 * A script that did not come. A browser remembers that of its address for as long as the page stands, and
 * does not even ask again (tried in Chrome's engine and in Safari's), so another try is another page.
 */
export class MissingScript extends Error {}

/** `import()`, with a failure that says it is one of a script. */
export async function script<T>(bring: () => Promise<T>): Promise<T> {
  try {
    return await bring();
  } catch (error) {
    throw new MissingScript(String(error));
  }
}

/** Waits for a reason to think it would come now: the connection is back, or somebody is back at the page. */
const anotherChance = (signal: AbortSignal) =>
  new Promise<void>((go) => {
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

/**
 * Does `work` until it succeeds. **One request that fails is not news** (#181): a phone changes networks, a
 * server restarts, and the next try a second later would do. `failed` is called when three in a row did
 * not, or when ten seconds brought nothing, and in both cases what comes later is still answered with.
 * There is no answer once `signal` ends it, and none for a script, which no other try would bring.
 */
export async function untilItComes<T>(work: () => Promise<T>, { signal, failed }: { signal: AbortSignal; failed: () => void }): Promise<T> {
  const forget = afterSeenFor(document, LONGEST_SILENCE_MS, failed);
  signal.addEventListener('abort', forget);
  try {
    for (let tries = 0; ; tries++) {
      try {
        return await work();
      } catch (error) {
        signal.throwIfAborted();
        console.error(error);
        if (error instanceof MissingScript) throw error;
      }
      const pause = AGAIN_AFTER_MS[tries % (AGAIN_AFTER_MS.length + 1)];
      if (pause === undefined) {
        failed();
        await anotherChance(signal);
      } else await new Promise((up) => setTimeout(up, pause));
      signal.throwIfAborted();
    }
  } finally {
    forget();
    signal.removeEventListener('abort', forget);
  }
}
