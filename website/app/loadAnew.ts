import { anotherChance } from './untilItComes';

const KEY = 'ponor-loaded-anew';
/** Trouble within this long of the last time is the same trouble, and the page would load itself for ever. */
const SAME_TROUBLE_MS = 60_000;

/** Remembers that the page is loaded anew now. Not when it has just been, nor where nothing can be remembered. */
function firstTime(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? -Infinity);
    if (Date.now() - last < SAME_TROUBLE_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/** Whether there is a page to load. A browser without one would put its own in the place of what somebody reads. */
const isThere = () =>
  fetch(window.location.href, { cache: 'no-store' }).then(
    (page) => page.ok,
    () => false,
  );

/**
 * Loads the page anew for a script that did not come, once. `failed` is called when that did not help, and
 * while there is no page to load: then it waits for the connection, or the visitor, to come back.
 */
export async function loadAnew({ signal, failed }: { signal: AbortSignal; failed: () => void }): Promise<void> {
  while (!(await isThere())) {
    if (signal.aborted) return;
    failed();
    await anotherChance(signal);
  }
  if (signal.aborted) return;
  if (firstTime()) window.location.reload();
  else failed();
}
