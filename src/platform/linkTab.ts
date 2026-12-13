/**
 * **What a browser does for a mail's link that opened beside the tab with the logbook** (#173).
 *
 * One tab at a time holds the logbook (`db/client.web.ts`), and a link in a confirmation or reset
 * mail opens a new one. That tab uses the link itself (`components/OpenElsewhere.tsx`), and these are
 * the parts of it only a browser has (`linkTab.web.ts`). A phone runs one copy of the app, so here
 * nothing is kept, told or heard.
 */

/** Keeps what the auth client needs to use a link, and answers the way to put it back. */
export function keepLinkKeys(): () => void {
  return () => {};
}

/** Takes a link that has been used out of the page's address. */
export function dropLinkFromAddress(): void {}

/** Says, from the copy with the logbook, that it turned an account away (#115). */
export function tellTurnedAway(): void {}

/** Hears that another copy turned the account away. Answers the way to stop. */
export function onTurnedAway(_listener: () => void): () => void {
  return () => {};
}
