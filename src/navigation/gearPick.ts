import { router } from 'expo-router';

import { newId } from '../domain/ids';
import { backToSettings } from './leaveScreen';

/**
 * Handing a new item back to the dive form (#58): *Add an item* on the form pushes the item page
 * over it, and the form needs the new item's id once it is saved. A route cannot return a value
 * and a callback cannot travel in a URL, so the form registers `onAdded` under a fresh token,
 * pushes `/gear/new` with only that token, and the page completes the token with the id it wrote.
 *
 * `placePick.ts` is the model and its docblock carries the reasoning; what is the same here:
 * the registry is module state (a request holds a function, which a URL cannot), completing is
 * **idempotent** (a double tap must not hand the id over twice or close a second screen — the
 * second `back` would pop the dive form and lose what was typed), and a token this module never
 * saw (a JS reload under the open page) still closes the page rather than leaving it standing — for
 * Settings, as the page's own `‹ Cancel` does, when a browser's reload left nothing under it (#177).
 * The one difference is that there is a single page to close, so no screen count.
 */

const requests = new Map<string, (id: string) => void>();
/** Tokens completed or forgotten — a settled token does nothing, an unseen one still closes the page. */
const settled = new Set<string>();

/** Registers `onAdded` under a fresh token and pushes the new-item page for it. */
export function openNewGearItem(onAdded: (id: string) => void): void {
  const token = newId();
  requests.set(token, onAdded);
  router.push({ pathname: '/gear/new', params: { token } });
}

/** The callback behind a token, or null when it was completed, forgotten or lost to a reload. */
export function gearPickRequest(token: string): ((id: string) => void) | null {
  return requests.get(token) ?? null;
}

/**
 * Delivers the new item's id to the form once, settles the token and closes the page. A token
 * already settled does nothing; one never seen still closes the page. The page closes even when
 * `onAdded` throws, so a failure in the form cannot leave the item page standing over it.
 */
export function completeGearPick(token: string, id: string): void {
  if (settled.has(token)) return;
  const onAdded = requests.get(token);
  requests.delete(token);
  settled.add(token);
  try {
    onAdded?.(id);
  } finally {
    backToSettings();
  }
}

/** Drops a request without delivering anything — the page was left with nothing added — and settles
 * the token, so a save that lands after `‹ Cancel` cannot close a second screen. */
export function forgetGearPick(token: string): void {
  requests.delete(token);
  settled.add(token);
}
