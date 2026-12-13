import { useSyncExternalStore } from 'react';

import type { LogbookOwner } from '../db/syncState';

/**
 * **What the last mail link did, for the account screen to say** (2026-11-14) — and, since #115,
 * a sync cycle's refusal of a session.
 *
 * A link from the confirmation or reset mail arrives at the root of the app (`AuthLinks.tsx`),
 * not at a screen, and the screen that has to speak about it is mounted afterwards — or was
 * already showing a sign-in form. So the outcome is held here, outside any component, and read
 * with `useAuthLinkState`.
 *
 * - `working` — a link has arrived and its code is being exchanged. Said at once, so the diver
 *   does not land on a sign-in form and start typing into it.
 * - `signedIn` — a confirmation link signed the diver in; `adopted` is §7.4's count, and
 *   `replaced` whose logbook was erased to make room (#115), if any.
 * - `recovery` — a reset link signed the diver in, and what they came for is a new password.
 * - `passwordChanged` — that new password was saved; `replaced` as for a sign-in, when there is one.
 * - `failed` — the link could not be used; `message` is the app's own sentence. `confirmed` when it
 *   came too late to sign in but confirmed the address (#176).
 * - `refused` — the link's sign-in was ended again, because the phone keeps another account's
 *   logbook with rows it has not sent (#115); the account screen says so, from `previous` and
 *   `pending`, and offers the way out. `email` is the address of the account turned away, for the
 *   form after the way out; `recovery` says the link was a reset's, which the refusal used up. A
 *   sync cycle that refuses a session lands here too (`cloud/syncEngine.ts`): the screen that has to
 *   say it is the same, and so is what it has to say.
 * - `replaced` — a sync cycle erased another account's logbook, all of it sent, to make room for a
 *   session that reached it without a sign-in's claim (#115): in a browser, one a mail's link made in
 *   another tab (#173). `previous` is whose.
 *
 * Module state rather than a context because the writer is a root effect and the reader is a
 * screen, and nothing between them has any business carrying it. It lives for the app's run and
 * no longer: a link's outcome is news, not a setting.
 */
export type AuthLinkState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'working' }
  | { readonly kind: 'signedIn'; readonly adopted: number; readonly replaced: LogbookOwner | null }
  | { readonly kind: 'recovery'; readonly adopted: number; readonly replaced: LogbookOwner | null }
  | { readonly kind: 'passwordChanged'; readonly replaced?: LogbookOwner }
  | { readonly kind: 'failed'; readonly message: string; readonly confirmed?: true }
  | { readonly kind: 'replaced'; readonly previous: LogbookOwner }
  | {
      readonly kind: 'refused';
      readonly previous: LogbookOwner;
      readonly pending: number;
      readonly email: string | null;
      readonly recovery: boolean;
    };

/** What follows a new password being saved: the same news, with whose logbook the sign-in erased, which
 * the form had no room to say. */
export function passwordSaved(link: AuthLinkState): AuthLinkState {
  const replaced = link.kind === 'recovery' ? link.replaced : link.kind === 'replaced' ? link.previous : null;
  return replaced === null ? { kind: 'passwordChanged' } : { kind: 'passwordChanged', replaced };
}

let current: AuthLinkState = { kind: 'idle' };
const listeners = new Set<() => void>();

export function authLinkState(): AuthLinkState {
  return current;
}

export function setAuthLinkState(next: AuthLinkState): void {
  current = next;
  for (const listener of listeners) listener();
}

/**
 * **What a sign-in left to say ends with its session.** A session can end without *Sign out*, the
 * server refusing to renew it, and the next diver to sign in must not read whose logbook the last one
 * replaced, or meet the last one's form for a new password. What is about nobody being signed in, a
 * link that failed or an account turned away, stays.
 */
export function endSignInNews(): void {
  const { kind } = current;
  if (kind === 'signedIn' || kind === 'recovery' || kind === 'passwordChanged' || kind === 'replaced') {
    setAuthLinkState({ kind: 'idle' });
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAuthLinkState(): AuthLinkState {
  return useSyncExternalStore(subscribe, authLinkState, authLinkState);
}
