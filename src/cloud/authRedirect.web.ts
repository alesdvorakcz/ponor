import { webBase } from '../platform/webBase';
import type { confirmationRedirect as nativeConfirmationRedirect } from './authRedirect';
import { inTheAppsLanguage } from './authRedirectAddress';

/**
 * **Where the mails' links land in a browser: the app itself, on the page's own origin** (#26), in the
 * folder it stands in there (`ponor.app/app/`, #229). A browser cannot open `ponor://`, and DESIGN.md
 * §5 has every client name its own redirect rather than share the project's Site URL, so a sign-up or a
 * reset asked for here comes back here — to the published app, to a pull request's preview, or to a
 * laptop serving an export. **An address that is not on Supabase's Redirect URLs list is not refused**:
 * the link goes to the Site URL instead, the published app, another origin without this browser's PKCE
 * verifier, so it fails there as a link that cannot be used. Each address a diver signs up from has to
 * be on the list (DESIGN.md §5).
 *
 * The link must be opened in the browser that asked for it: under PKCE the code in it is worth
 * nothing without the verifier this browser kept when it asked (`cloud/supabase.ts`).
 */
export function confirmationRedirect(): string {
  return inTheAppsLanguage(`${window.location.origin}${webBase()}/`);
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's answer is substitutable for the phone's (`import type`, so erased). */
export type WebConfirmationRedirectMatchesNative = Assert<
  typeof confirmationRedirect extends typeof nativeConfirmationRedirect ? true : false
>;
