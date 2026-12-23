import { useSyncExternalStore } from 'react';

/**
 * **Which of *Account & data*'s acts on this phone's logbook is running, wherever it was started**
 * (#163, review 2 of PR #201).
 *
 * The page's acts all work on the logbook: an export reads it whole, an import writes into it, *Start
 * over*, *Delete account* and *Sign out* erase it. One at a time is the page's rule (§0.6, #153) — the
 * pill whose act runs turns its ring, every other dims and takes no press, and each handler refuses a
 * second start. **It used to be one mount's state, and since #163 one mount is not the page.** The page
 * is on a stack: ‹ Back unmounts it while its act runs on (an import's result is then pinned on the
 * Dives list, `importNotice.ts`), and opened again it was idle, so a second import of the same folder
 * could run beside the first. `importFiles` reads, then writes, across awaits, and two runs can each
 * miss the other's dive and write it twice. A mail's link can also open `/account`, which draws the
 * page too, over a mounted `/account-data`: two pages, two guards. The old Settings tab never unmounted,
 * which is why this was never needed.
 *
 * So the act is held here, for the app's run, and every mounted page reads it (`useLogbookAct`). Where
 * an act's **result** is said is not decided here: the mount that started it says it while it is on
 * screen, and an import whose page has gone leaves it on the Dives list. An export's is said by whichever
 * page is in front, and on the list when none is (`exportNotice.ts`, #216).
 *
 * **The guard is synchronous**: `beginLogbookAct` refuses at once while anything runs and hands back the
 * act's own way to end, called in its `finally`, so two presses in one frame — on one page or on two —
 * cannot both start, and an act that ends late cannot end the one after it. Here beside `importNotice.ts`
 * because both are about this phone's logbook rather than about a screen; neither is cloud.
 */
/** `exportPart` is either file made of the part that is here (#216): its own button's act, not a file's. */
export type LogbookAct = 'exportCsv' | 'exportJson' | 'exportPart' | 'import' | 'startOver' | 'deleteAccount' | 'signOut';

let running: { readonly act: LogbookAct } | null = null;
const listeners = new Set<() => void>();

function set(next: { readonly act: LogbookAct } | null): void {
  running = next;
  for (const listener of listeners) listener();
}

/**
 * Starts `act` if nothing runs: its own end, to call in a `finally`, or `null` when another act is
 * running and this one must not start.
 */
export function beginLogbookAct(act: LogbookAct): (() => void) | null {
  if (running !== null) return null;
  const mine = { act };
  set(mine);
  return () => {
    if (running === mine) set(null);
  };
}

/** The act running, or `null` for none. */
export function logbookAct(): LogbookAct | null {
  return running?.act ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLogbookAct(): LogbookAct | null {
  return useSyncExternalStore(subscribe, logbookAct, logbookAct);
}

/**
 * **For tests alone**: in the app every act ends in its own `finally`. A test may hold an act on a
 * promise that never settles, and the next one starts with nothing running.
 */
export function forgetLogbookAct(): void {
  if (running !== null) set(null);
}
