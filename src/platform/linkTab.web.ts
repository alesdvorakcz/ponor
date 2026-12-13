import type {
  dropLinkFromAddress as nativeDrop,
  keepLinkKeys as nativeKeep,
  onTurnedAway as nativeOn,
  tellTurnedAway as nativeTell,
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
 * request that never reached the server (2.112.4, `_exchangeCodeForSession`), and without it the link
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
 * The one thing said between tabs: the tab with the logbook ended a session, because the logbook is
 * another account's and holds changes that were never sent (#115). The session's end reaches every
 * tab by itself, but not the reason, and the mail's tab has to give one.
 */
const CHANNEL = 'ponor-turned-away';

export function tellTurnedAway(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage('turned away');
  channel.close();
}

export function onTurnedAway(listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = () => listener();
  return () => channel.close();
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's half is substitutable for the phone's (`import type`, so erased). */
export type WebLinkTabMatchesNative = Assert<
  (typeof keepLinkKeys extends typeof nativeKeep ? true : false) &
    (typeof dropLinkFromAddress extends typeof nativeDrop ? true : false) &
    (typeof tellTurnedAway extends typeof nativeTell ? true : false) &
    (typeof onTurnedAway extends typeof nativeOn ? true : false)
>;
