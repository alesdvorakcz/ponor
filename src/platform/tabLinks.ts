/**
 * **A mail link opened in a tab that cannot take it, handed to the tab that can** (#26).
 *
 * Only the browser needs this (`tabLinks.web.ts`): one tab at a time holds the logbook
 * (`db/client.web.ts`), and a link in a confirmation or reset mail opens a NEW tab, which waits
 * behind the one the diver signed up from. A phone runs one copy of the app, so there is never
 * another copy to hand a link to: here nothing is passed and nothing arrives.
 */

/**
 * Hands `url` to the copy of the app that holds the logbook, and calls `onTaken` if and when that
 * copy says it took it; a link nobody took stays where it is. Answers the way to stop waiting.
 */
export function passLinkToOtherTab(_url: string, _onTaken: () => void): () => void {
  return () => {};
}

/** Listens for links another tab hands over, and says each was taken. Answers the way to stop. */
export function onLinkFromOtherTab(_take: (url: string) => void): () => void {
  return () => {};
}
