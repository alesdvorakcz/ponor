import * as Linking from 'expo-linking';

/**
 * Opening a centre's phone number or email in whatever this phone uses for them. What may be opened at all
 * is `domain/contact.ts`' to say, and nothing is logged (`cloud/auth.ts`' reason, §9's Sentry).
 */
export { mailtoUrl, telUrl } from '../domain/contact';

/** Opens an address `telUrl` or `mailtoUrl` made. A refusal — no dialler, no mail app — leaves the
 * diver on the page they were reading, as `openWebsite` does. */
export async function openContactUrl(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    // A dead press either way, and no sentence worth drawing (`openWebsite.ts`).
  }
}
