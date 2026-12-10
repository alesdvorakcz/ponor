import type { onLinkFromOtherTab as nativeOn, passLinkToOtherTab as nativePass } from './tabLinks';

/**
 * **The browser's hand-off of a mail link between tabs** (#26; `tabLinks.ts` says why).
 *
 * A `BroadcastChannel` reaches every other tab of this origin, and only the tab that holds the
 * logbook listens (`cloud/AuthLinks.tsx`, which is mounted only once the database is open). Under
 * PKCE the code in the link needs the verifier the browser kept when the mail was asked for; that
 * sits in `localStorage`, which every tab of the origin shares, so the other tab can spend it.
 *
 * Once handed on, the link is taken out of this tab's address. When the other tab closes, this one
 * opens the logbook and reads its own address as a link (`AuthLinks`); a code already spent there
 * would only fail.
 */
const CHANNEL = 'ponor-links';

export function passLinkToOtherTab(url: string): boolean {
  if (typeof BroadcastChannel === 'undefined') return false;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(url);
  channel.close();
  window.history.replaceState(null, '', window.location.pathname);
  return true;
}

export function onLinkFromOtherTab(take: (url: string) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if (typeof event.data === 'string') take(event.data);
  };
  return () => channel.close();
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's hand-off is substitutable for the phone's (`import type`, so erased). */
export type WebTabLinksMatchNative = Assert<
  (typeof passLinkToOtherTab extends typeof nativePass ? true : false) &
    (typeof onLinkFromOtherTab extends typeof nativeOn ? true : false)
>;
