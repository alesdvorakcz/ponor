import type { openTab as NativeOpenTab } from './openTab';

/**
 * **In a browser a page outside the app gets a tab of its own** (#15). Expo's `openURL` puts it in the
 * app's, and then what stood there is gone, a half-filled form included: Back starts the app again. With
 * `noopener` the new page has no way back into this one.
 */
export async function openTab(url: string): Promise<void> {
  window.open(url, '_blank', 'noopener');
}

type Assert<T extends true> = T;

/** Type-level proof that this stands in for the native one, as `notify.web.ts`'s does. */
export type OpenTabMatches = Assert<typeof openTab extends typeof NativeOpenTab ? true : false>;
