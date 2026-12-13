import { CONFIRMATION_REDIRECT, inTheAppsLanguage } from './authRedirectAddress';

/**
 * **Where both mails' links land on this platform** (#26): on a phone, the app's scheme, with the
 * app's language when it is not English (#14). The browser's twin (`authRedirect.web.ts`) answers
 * with the page's own address, since a browser cannot open `ponor://` and §5 has every client name
 * its own redirect. What the two share is in `authRedirectAddress.ts`, because a twin that imported
 * this file would import itself (`platform/webTwins.test.ts`).
 */
export function confirmationRedirect(): string {
  return inTheAppsLanguage(CONFIRMATION_REDIRECT);
}
