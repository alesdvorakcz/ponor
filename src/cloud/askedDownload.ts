import { useSyncExternalStore } from 'react';

import { type SyncOutcome } from './syncEngine';

/**
 * **The try a diver asked for, of a first download that failed** (#106): whether it is out, and how the last
 * one ended. One for the app and not one for each card (the second review of PR #258). The download is one,
 * and a card does not last: Search draws a new list for every letter typed, and the same card stands on the
 * Map, in the lists and on the pickers. Kept in the card, a press was forgotten at the next letter: no ring
 * over a try that was still out, and the first sentence again after it had failed.
 *
 * In memory, as `catalogueDownload.ts` keeps whether the last cycle failed: after a restart the first cycle
 * says it again. It asks nothing itself; `CatalogueDownloadNotice` does.
 */
export interface AskedDownload {
  readonly running: boolean;
  /** How the last try asked for ended; null until one has, and once the download has moved since. */
  readonly answer: SyncOutcome | null;
}

const NOTHING: AskedDownload = { running: false, answer: null };

let asked = NOTHING;
/** Which try is out. One that was forgotten ends without a word. */
let turn = 0;
const listeners = new Set<() => void>();

function say(next: AskedDownload): void {
  asked = next;
  for (const listener of listeners) listener();
}

/** Begins a try and hands over the way to end it, or null while one is out: a double press is one. */
export function beginAsking(): ((answer: SyncOutcome) => void) | null {
  if (asked.running) return null;
  turn += 1;
  const mine = turn;
  say({ ...asked, running: true });
  return (answer) => {
    if (mine === turn) say({ running: false, answer });
  };
}

/** The download has moved or failed anew (`noteDownload`), so the last answer is not about it any more. */
export function forgetAnswer(): void {
  if (asked.answer !== null) say({ ...asked, answer: null });
}

/** Everything, a try that is out included: a test's. */
export function forgetAsking(): void {
  turn += 1;
  say(NOTHING);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const current = () => asked;

export function useAskedDownload(): AskedDownload {
  return useSyncExternalStore(subscribe, current, current);
}
