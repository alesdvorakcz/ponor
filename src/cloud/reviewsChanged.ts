import { useSyncExternalStore } from 'react';

/**
 * **A word to every page with reviews that what they may show has changed** (#43): a diver was blocked or
 * let back. The pages lie under each other (a site's, the list of them all, the writer's own), and each
 * reads again when this moves, so nobody meets a blocked diver's words on the way back.
 */
let version = 0;
const listeners = new Set<() => void>();

export function reviewsChanged(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => version;

export function useReviewsVersion(): number {
  return useSyncExternalStore(subscribe, read, read);
}
