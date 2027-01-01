/**
 * **Who is signed in and where they have dived, for every part of a page** (#181). Read once for a visit and kept
 * in memory. Gone from the page the moment the session is, whichever tab ended it.
 */
import { useSyncExternalStore } from 'react';

import { sessionKey, sessionUser, SIGNED_IN } from '../session';
import { script, untilItComes } from '../untilItComes';
import type { Diver } from './diver';
import type { DivesAt } from './readDives';

/** `none` for nobody, and for somebody whose session is over; `failed` while the dives do not come. */
export type DiverState = { state: 'none' | 'reading' | 'failed'; diver: null } | { state: 'here'; diver: Diver };

const NONE: DiverState = { state: 'none', diver: null };
const READING: DiverState = { state: 'reading', diver: null };
const FAILED: DiverState = { state: 'failed', diver: null };

let now: DiverState = NONE as DiverState;
let where: DivesAt | null = null;
/** The reading under way, or the last one, and whose dives it was for. */
let reading: { user: string; leave: AbortController; over: boolean; failed: boolean } | null = null;
const listeners = new Set<() => void>();

function set(next: DiverState): void {
  if (next === now) return;
  now = next;
  for (const listener of listeners) listener();
}

function read(from: DivesAt, user: string): void {
  const mine = { user, leave: new AbortController(), over: false, failed: false };
  reading = mine;
  // What was read before stands until there is something newer.
  const unlessHere = (next: DiverState) => now.state !== 'here' && set(next);
  unlessHere(READING);
  untilItComes(async (signal) => (await script(() => import('./readDives'))).readDives(from, signal), {
    signal: mine.leave.signal,
    failed: () => {
      mine.failed = true;
      if (reading === mine) unlessHere(FAILED);
    },
  }).then(
    (diver) => {
      if (reading !== mine) return;
      // Somebody else signed in between the two. `''` is a session that did not say whose it is.
      if (diver !== null && user !== '' && diver.user !== user) {
        reading = null;
        set(NONE);
        return look();
      }
      mine.over = true;
      set(diver === null ? NONE : { state: 'here', diver });
    },
    () => {
      if (reading !== mine) return;
      mine.over = mine.failed = true;
      unlessHere(FAILED);
    },
  );
}

/**
 * Looks whose session this browser holds now, and does what follows from it. `again` for dives that may have changed.
 * Those that did not come are asked for anew whenever it looks: the try that waits for the browser to say that the
 * connection is back may wait for good.
 */
function look(again = false): void {
  if (where === null) return;
  const user = sessionUser(sessionKey(where.url));
  document.documentElement.classList.toggle(SIGNED_IN, user !== null);
  if (reading !== null && reading.user !== user) {
    reading.leave.abort(new Error('Somebody else, or nobody'));
    reading = null;
    set(NONE);
  }
  if (user === null || listeners.size === 0) return;
  if (reading !== null && !reading.failed && !(again && reading.over)) return;
  reading?.leave.abort(new Error('Another try'));
  read(where, user);
}

/** On a new page. A session can go without a word: the library takes away one that the server will not renew. */
export const lookForDiver = (): void => look();

/** From the page's first moment in the browser. Answers the way to stop. */
export function watchDiver(from: DivesAt): () => void {
  where = from;
  const key = sessionKey(from.url);
  const changed = (event: StorageEvent) => (event.key === key || event.key === null) && look();
  // A page a browser kept whole and brought back heard nothing while it was away.
  const back = (event: PageTransitionEvent) => event.persisted && look(true);
  window.addEventListener('storage', changed);
  window.addEventListener('pageshow', back);
  look();
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener('pageshow', back);
    reading?.leave.abort(new Error('The page is gone'));
    reading = null;
    where = null;
    set(NONE);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  look();
  return () => void listeners.delete(listener);
}

/** Nobody until the page is the browser's: the server makes one page for everybody. */
export const useDiver = (): DiverState => useSyncExternalStore(subscribe, () => now, () => NONE);
