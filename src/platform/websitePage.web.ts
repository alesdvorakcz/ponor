import { webBase } from './webBase';
import type { openWebsitePage as nativeOpen, pageOfWebsite as nativePage } from './websitePage';

/**
 * The browser's half (`websitePage.ts` says what it is for).
 *
 * **Anybody can write a link to the form with any address in it**, so what comes back is a path of this
 * origin and never an address: whoever signs in through a link of somebody else's making ends up on the
 * website and nowhere else. A page of the app is refused too. The form itself would be one, and would
 * lead to itself.
 */
export function pageOfWebsite(from: unknown): string | null {
  const app = webBase();
  // On a development server the app stands at the root, and there is no website.
  if (app === '' || typeof from !== 'string' || from === '') return null;
  try {
    const { origin } = window.location;
    const read = new URL(from, origin);
    if (read.origin !== origin) return null;
    const path = decodeURIComponent(read.pathname);
    // `/.//elsewhere` is a path of this origin as it is read, and another address as it comes out.
    if (path.startsWith('//') || path === app || path.startsWith(`${app}/`)) return null;
    return read.pathname + read.search + read.hash;
  } catch {
    return null;
  }
}

/** In place of this entry of the browser's history: *Back* from there is not to lead to the form again. */
export function openWebsitePage(page: string): void {
  window.location.replace(page);
}

type Assert<T extends true> = T;

/** Type-level proof that this stands in for the phone's, as `notify.web.ts`'s does. */
export type WebWebsitePageMatchesNative = Assert<
  (typeof pageOfWebsite extends typeof nativePage ? true : false) & (typeof openWebsitePage extends typeof nativeOpen ? true : false)
>;
