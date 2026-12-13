/**
 * **What a browser does for a mail's link that opened beside the tab with the logbook** (#173).
 *
 * One tab at a time holds the logbook (`db/client.web.ts`), and a link in a confirmation or reset
 * mail opens a new one. That tab uses the link itself (`components/OpenElsewhere.tsx`), and these are
 * the parts of it only a browser has (`linkTab.web.ts`). A phone runs one copy of the app, so here
 * nothing is kept, told or heard.
 */

/** Why a link signed nobody in, for a copy of the app that has to say it in its own words. */
export type LinkFailure = 'confirmedLate' | 'notValid' | 'expired' | 'unusable';

/** Leaves word, from the copy that used the link, that it signed nobody in (#176). */
export function tellLinkFailed(_why: LinkFailure): void {}

/** Why a link has failed since that moment, when a mail was asked for here; null while none has, and
 * for nobody waiting. Live. */
export function useLinkFailedSince(_since: number | null): LinkFailure | null {
  return null;
}

/** Takes a link that has been used out of the page's address. */
export function dropLinkFromAddress(): void {}

/** Remembers, for as long as this tab lasts, that the link has had its answer. */
export function markLinkUsed(_url: string): void {}

/** Whether this tab has already used the link, before a reload. */
export function linkUsedHere(_url: string): boolean {
  return false;
}

/** Leaves word, from the copy with the logbook, that it turned this account away (#115). */
export function tellTurnedAway(_userId: string): void {}

/** Takes that word back: the logbook has taken this account after all. */
export function forgetTurnedAway(_userId: string): void {}

/** Whether another copy has turned this account away since that moment. */
export function turnedAwaySince(_userId: string, _since: number): boolean {
  return false;
}

/** When another copy turned this account away, in milliseconds; 0 for never. Live. */
export function useTurnedAwayAt(_userId: string | null): number {
  return 0;
}

/** Hears that the diver is looking at this copy again. Answers the way to stop. */
export function onLookedAt(_listener: () => void): () => void {
  return () => {};
}
