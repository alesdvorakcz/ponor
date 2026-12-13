import { useSyncExternalStore } from 'react';

/**
 * **What the mail's tab has on screen while another tab has the logbook** (#173), for the two that
 * have to know when the logbook comes to this one: the root layout, which must not open the app over
 * a password being typed (`holding`), and `AuthLinks`, which takes the diver to the account screen
 * when the page had something to say (`showing`).
 *
 * Written by `components/OpenElsewhere.tsx` alone. Module state, as the link's outcome is
 * (`authLinkState.ts`): the writer is gone by the time `AuthLinks` reads it. Never written on a
 * phone, which has no second tab.
 */
export interface LinkPage {
  /** The page says more than that Ponor is open elsewhere. */
  readonly showing: boolean;
  /** A link is being used, or a new password is being typed or saved: the app waits. */
  readonly holding: boolean;
}

let current: LinkPage = { showing: false, holding: false };
const listeners = new Set<() => void>();

export function linkPage(): LinkPage {
  return current;
}

export function setLinkPage(next: LinkPage): void {
  if (next.showing === current.showing && next.holding === current.holding) return;
  current = next;
  for (const listener of listeners) listener();
}

/** Whether the app has to wait for this page, live, for the root layout. */
export function useLinkPageHolding(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current.holding,
  );
}
