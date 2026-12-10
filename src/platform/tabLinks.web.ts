import type { onLinkFromOtherTab as nativeOn, passLinkToOtherTab as nativePass } from './tabLinks';

/**
 * **The browser's hand-off of a mail link between tabs** (#26; `tabLinks.ts` says why).
 *
 * A `BroadcastChannel` reaches every other tab of this origin, and only the tab that holds the
 * logbook listens (`cloud/AuthLinks.tsx`, which is mounted only once the database is open). Under
 * PKCE the code in the link needs the verifier the browser kept when the mail was asked for; that
 * sits in `localStorage`, which every tab of the origin shares, so the other tab can spend it.
 *
 * **The hand-off is answered** (review of PR #139). The tab that takes a link says so on the same
 * channel, and only then does the waiting tab take the link out of its own address and say it was
 * passed on. With no answer inside `ANSWER_MS` — the holder is still opening, or stuck on an error
 * screen with the lock still held — nothing is said and the link stays: when that tab closes, this
 * one opens the logbook and reads its own address as a link (`AuthLinks`).
 */
const CHANNEL = 'ponor-links';

/** How long a waiting tab waits for the holder to say it took the link, in milliseconds. */
const ANSWER_MS = 500;

/** What goes over the channel: a link, and the answer that it was taken, matched by `id`. */
type Message = { kind: 'link'; id: string; url: string } | { kind: 'taken'; id: string };

function isMessage(data: unknown): data is Message {
  if (typeof data !== 'object' || data === null) return false;
  const { kind, id, url } = data as { kind?: unknown; id?: unknown; url?: unknown };
  if (typeof id !== 'string') return false;
  return kind === 'taken' || (kind === 'link' && typeof url === 'string');
}

export function passLinkToOtherTab(url: string): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(false);
  const id = crypto.randomUUID();
  const channel = new BroadcastChannel(CHANNEL);
  return new Promise((resolve) => {
    const finish = (taken: boolean) => {
      clearTimeout(timer);
      channel.close();
      if (taken) window.history.replaceState(null, '', window.location.pathname);
      resolve(taken);
    };
    const timer = setTimeout(() => finish(false), ANSWER_MS);
    channel.onmessage = (event: MessageEvent) => {
      if (isMessage(event.data) && event.data.kind === 'taken' && event.data.id === id) finish(true);
    };
    const message: Message = { kind: 'link', id, url };
    channel.postMessage(message);
  });
}

export function onLinkFromOtherTab(take: (url: string) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if (!isMessage(event.data) || event.data.kind !== 'link') return;
    take(event.data.url);
    const answer: Message = { kind: 'taken', id: event.data.id };
    channel.postMessage(answer);
  };
  return () => channel.close();
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's hand-off is substitutable for the phone's (`import type`, so erased). */
export type WebTabLinksMatchNative = Assert<
  (typeof passLinkToOtherTab extends typeof nativePass ? true : false) &
    (typeof onLinkFromOtherTab extends typeof nativeOn ? true : false)
>;
