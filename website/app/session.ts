/**
 * **Whether this browser holds the app's session** (#181). The website and the app share an address, so what the
 * app keeps in the browser's store can be seen here. The script in a page's head looks for its name alone. What is
 * under it opens the diver's logbook, and only the scripts of `diver/` read that.
 */

/** On `<html>` while there is one. The style sheet picks the words by it (`guest-only`, `signed-in-only`). */
export const SIGNED_IN = 'signed-in';

/** The name the sign-in library keeps a session by, made as `@supabase/supabase-js` makes it for the app. */
export const sessionKey = (url: string): string => `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;

/**
 * The one script in the head of every page. It runs before anything is painted, so nobody sees *Open the app*
 * turn into *Your logbook*. A browser that lets nobody at its store throws, and nobody is signed in there.
 */
export const sessionCheck = (key: string): string =>
  `try{if(${JSON.stringify(key)}in localStorage)document.documentElement.classList.add("${SIGNED_IN}")}catch{}`;

/** Whose session it is: null without one, and `''` for one that does not say. */
export function sessionUser(key: string): string | null {
  let kept: string | null;
  try {
    kept = localStorage.getItem(key);
  } catch {
    return null;
  }
  try {
    return kept === null ? null : String((JSON.parse(kept) as { user?: { id?: unknown } } | null)?.user?.id ?? '');
  } catch {
    return '';
  }
}
