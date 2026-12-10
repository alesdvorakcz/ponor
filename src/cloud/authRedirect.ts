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
 * **Where both mails' links land on this platform** (#26): on a phone, the app's scheme. The
 * browser's twin (`authRedirect.web.ts`) answers with the page's own address, since a browser
 * cannot open `ponor://` and §5 has every client name its own redirect.
 */
export function confirmationRedirect(): string {
  return CONFIRMATION_REDIRECT;
}
