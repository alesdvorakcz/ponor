import { activeLanguage } from '../i18n';

/**
 * Where the confirmation link sends the diver back to — the app's own scheme (`app.config.ts`).
 *
 * **Passed explicitly rather than left to the project's Site URL, because the default is wrong
 * and fails silently.** Supabase falls back to that dashboard setting when a caller says
 * nothing, and a fresh project's is `http://localhost:3000`: the address is still verified
 * server-side, so the account really is confirmed, and the diver is then dropped on a dead page
 * carrying their access token in the fragment. Everything worked and nothing looked like it
 * did — found by the owner on the first real sign-up this project has ever had.
 *
 * A literal rather than a read of the config: `expo-linking`'s resolver is a native module this
 * file has no other reason to reach for, and the scheme is a published fact about the app, not
 * a build-time variable. `src/cloud/auth.test.ts` pins it against `app.config.ts` so the two
 * cannot drift.
 */
export const CONFIRMATION_REDIRECT = 'ponor://';

/**
 * **How a mail learns the app's language** (#14, the owner's call: a mail speaks the language the
 * app does). The auth server writes the two mails itself and knows nothing of the app but this
 * address, which reaches a mail's subject and body as `.RedirectTo`; the templates
 * (`supabase/mail/`) compare it, whole, with the two Czech ones. So nothing is stored about the
 * diver, and the language is the one on screen at the press.
 *
 * **Only Czech says so.** English keeps the address every build before #14 sent, so those builds
 * go on getting a mail, and Supabase's Redirect URLs list needs one new entry and not two: without
 * `ponor://?lang=cs` on it a Czech phone's link goes to the web app instead (supabase/README.md,
 * *Applying #14*). The link comes back with `lang` beside its `code`, which nobody reads.
 */
export const CZECH_REDIRECT_QUERY = '?lang=cs';

/** One of the platforms' addresses, in the language the app speaks now. */
export function inTheAppsLanguage(address: string): string {
  return activeLanguage() === 'cs' ? `${address}${CZECH_REDIRECT_QUERY}` : address;
}
