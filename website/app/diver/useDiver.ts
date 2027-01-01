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
/** An answer still on its way after this long is taken for one that will not come. */
const LONGEST_ANSWER_MS = 30_000;

interface Reading {
  /** Whose dives it is for. */
  user: string;
  leave: AbortController;
  over: boolean;
  /** It was said that the dives did not come. They still may: an answer can only be slow. */
  failed: boolean;
  /** Since when the request that is out now has been; null while none is. */
  since: number | null;
}
/** The one under way, or the last one; null when the next part that wants the dives is to begin one. */
let reading: Reading | null = null;
/** Whose session this browser held when it was last looked. What is on the page is theirs. */
let whose: string | null = null;
/** Whether another one may do what this one did not. */
const hopeless = ({ failed, since }: Reading): boolean => failed && (since === null || Date.now() - since > LONGEST_ANSWER_MS);
const listeners = new Set<() => void>();

function set(next: DiverState): void {
  if (next === now) return;
  now = next;
  for (const listener of listeners) listener();
}

function read(from: DivesAt, user: string): void {
  const mine: Reading = { user, leave: new AbortController(), over: false, failed: false, since: null };
  reading = mine;
  // What was read before stands until there is something newer.
  const unlessHere = (next: DiverState) => now.state !== 'here' && set(next);
  unlessHere(READING);
  const ask = async (signal: AbortSignal) => {
    const since = Date.now();
    mine.since = since;
    try {
      return await (await script(() => import('./readDives'))).readDives(from, signal);
    } finally {
      // One that was let go of can end after the next has begun.
      if (mine.since === since) mine.since = null;
    }
  };
  untilItComes(ask, {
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
      mine.failed = false;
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
 * Looks whose session this browser holds now, and does what follows from it. Dives that were read, or are being
 * read, are left alone but for two reasons: a new `page` is a new chance for those that did not come, since a browser on
 * a weak signal never says that the connection is back; and on the way `back` to a page they may have changed.
 */
function look(why: 'part' | 'page' | 'back' = 'part'): void {
  if (where === null) return;
  const user = sessionUser(sessionKey(where.url));
  document.documentElement.classList.toggle(SIGNED_IN, user !== null);
  const another = reading !== null && ((why !== 'part' && hopeless(reading)) || (why === 'back' && reading.over));
  if (whose !== user || another) {
    reading?.leave.abort(new Error(another ? 'Another try' : 'Somebody else, or nobody'));
    reading = null;
  }
  if (whose !== user) set(NONE);
  whose = user;
  // A page can open before any part of it that wants the dives: the map's list waits for its file.
  if (user !== null && reading === null && listeners.size > 0) read(where, user);
}

/** On a new page. A session can go without a word: the library takes away one that the server will not renew. */
export const lookForDiver = (): void => look('page');

/** From the page's first moment in the browser. Answers the way to stop. */
export function watchDiver(from: DivesAt): () => void {
  where = from;
  const key = sessionKey(from.url);
  const changed = (event: StorageEvent) => (event.key === key || event.key === null) && look();
  // A page a browser kept whole and brought back heard nothing while it was away.
  const back = (event: PageTransitionEvent) => event.persisted && look('back');
  window.addEventListener('storage', changed);
  window.addEventListener('pageshow', back);
  look();
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener('pageshow', back);
    reading?.leave.abort(new Error('The page is gone'));
    reading = null;
    whose = null;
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
