import { useSyncExternalStore } from 'react';

import type {
  dropLinkFromAddress as nativeDrop,
  forgetTurnedAway as nativeForgetAway,
  keepLinkKeys as nativeKeep,
  linkUsedHere as nativeUsedHere,
  markLinkUsed as nativeMarkUsed,
  onLookedAt as nativeLookedAt,
  tellTurnedAway as nativeTell,
  turnedAwaySince as nativeSince,
  useTurnedAwayAt as nativeTurnedAwayAt,
} from './linkTab';

/**
 * **The browser's half of a mail's link opened beside the tab with the logbook** (#173; `linkTab.ts`
 * says what it is for).
 *
 * Until #173 that tab handed the link to the one with the logbook over a `BroadcastChannel`, which
 * used it out of sight, and which an iPhone puts to sleep, so there nobody took it. Nothing about the
 * link needs the logbook: the verifier it is checked against and the session it makes are both in
 * `localStorage`, which every tab of the origin shares.
 */

/**
 * **The verifier outlives a failed exchange.** auth-js deletes it after every one, also after a
 * request that never reached the server (2.119.2, `_exchangeCodeForSession`), and without it the link
 * can never sign in: *Try again* would fail for good. So it is kept before the exchange and put back
 * when there was no answer. By the name's ending, which auth-js gives every key of the kind.
 */
const VERIFIER_KEY = '-code-verifier';

export function keepLinkKeys(): () => void {
  const { localStorage } = window;
  const kept: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    const value = key?.endsWith(VERIFIER_KEY) ? localStorage.getItem(key) : null;
    if (key !== null && value !== null) kept.push([key, value]);
  }
  return () => {
    for (const [key, value] of kept) localStorage.setItem(key, value);
  };
}

export function dropLinkFromAddress(): void {
  window.history.replaceState(null, '', window.location.pathname);
}

/**
 * **The address is not enough to say a link is used.** expo-router keeps the path the page was launched
 * with and writes it back when the tabs first mount, so the code is in the address again on Dives, and
 * a reload there would try it, be refused, and move the diver to the account screen. `sessionStorage`
 * lasts through a reload and ends with the tab. What it holds is worth nothing: the code is spent.
 */
const USED_KEY = 'ponor-used-link';

export function markLinkUsed(url: string): void {
  window.sessionStorage.setItem(USED_KEY, url);
}

export function linkUsedHere(url: string): boolean {
  return window.sessionStorage.getItem(USED_KEY) === url;
}

/**
 * **Why a session ended, for the tab that made it**: the tab with the logbook turned the account away,
 * because the logbook is another account's and holds changes that were never sent (#115). The
 * session's end reaches every tab by itself, but not the reason, and the mail's tab has to give one.
 *
 * A record in `localStorage` and not a message, because the mail's tab may be asleep when it is
 * written: an iPhone puts every tab but the one in front to sleep. It names the account and the time,
 * so nobody takes another sign-in's refusal, or an old one, for their own. It is taken back when the
 * logbook takes the account after all, as it does once the diver has removed the other one.
 */
const TURNED_AWAY_KEY = 'ponor-turned-away';

export function tellTurnedAway(userId: string): void {
  window.localStorage.setItem(TURNED_AWAY_KEY, JSON.stringify({ user: userId, at: Date.now() }));
}

function turnedAwayAt(userId: string | null): number {
  if (userId === null) return 0;
  try {
    const { user, at } = (JSON.parse(window.localStorage.getItem(TURNED_AWAY_KEY) ?? 'null') ?? {}) as Record<string, unknown>;
    return user === userId && typeof at === 'number' ? at : 0;
  } catch {
    return 0;
  }
}

export function turnedAwaySince(userId: string, since: number): boolean {
  const at = turnedAwayAt(userId);
  return at > 0 && at >= since;
}

export function forgetTurnedAway(userId: string): void {
  if (turnedAwayAt(userId) > 0) window.localStorage.removeItem(TURNED_AWAY_KEY);
}

function onRecord(listener: () => void): () => void {
  window.addEventListener('storage', listener);
  document.addEventListener('visibilitychange', listener);
  return () => {
    window.removeEventListener('storage', listener);
    document.removeEventListener('visibilitychange', listener);
  };
}

export function useTurnedAwayAt(userId: string | null): number {
  return useSyncExternalStore(onRecord, () => turnedAwayAt(userId));
}

export function onLookedAt(listener: () => void): () => void {
  const changed = () => {
    if (document.visibilityState === 'visible') listener();
  };
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's half is substitutable for the phone's (`import type`, so erased). */
export type WebLinkTabMatchesNative = Assert<
  (typeof keepLinkKeys extends typeof nativeKeep ? true : false) &
    (typeof dropLinkFromAddress extends typeof nativeDrop ? true : false) &
    (typeof markLinkUsed extends typeof nativeMarkUsed ? true : false) &
    (typeof linkUsedHere extends typeof nativeUsedHere ? true : false) &
    (typeof tellTurnedAway extends typeof nativeTell ? true : false) &
    (typeof turnedAwaySince extends typeof nativeSince ? true : false) &
    (typeof forgetTurnedAway extends typeof nativeForgetAway ? true : false) &
    (typeof useTurnedAwayAt extends typeof nativeTurnedAwayAt ? true : false) &
    (typeof onLookedAt extends typeof nativeLookedAt ? true : false)
>;
