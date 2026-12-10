import type { confirmationRedirect as nativeConfirmationRedirect } from './authRedirect';

export { CONFIRMATION_REDIRECT } from './authRedirect';

/**
 * **Where the mails' links land in a browser: the page's own address** (#26). A browser cannot
 * open `ponor://`, and DESIGN.md §5 has every client name its own redirect rather than share the
 * project's Site URL, so a sign-up or a reset asked for here comes back here — to the published
 * app, to a pull request's preview, or to a laptop serving an export. Supabase sends a link only
 * to an address on its Redirect URLs list, so each of those must be on it (DESIGN.md §5).
 *
 * The link must be opened in the browser that asked for it: under PKCE the code in it is worth
 * nothing without the verifier this browser kept when it asked (`cloud/supabase.ts`).
 */
export function confirmationRedirect(): string {
  return `${window.location.origin}/`;
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's answer is substitutable for the phone's (`import type`, so erased). */
export type WebConfirmationRedirectMatchesNative = Assert<
  typeof confirmationRedirect extends typeof nativeConfirmationRedirect ? true : false
>;
