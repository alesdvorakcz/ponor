import type { SupabaseClient } from '@supabase/supabase-js';

import { sessionStore } from './sessionStore';

/**
 * **Whose new password this device asked for** (#176), beside the session in the keychain.
 *
 * A forgotten password's mail is asked for as a magic link, because the auth server lets a reset's
 * link go stale five minutes after the press that asked for it (`requestPasswordReset`, cloud/auth.ts).
 * A magic link signs in and says nothing about a password, so the app remembers it for itself. It
 * can: the link works only on the device that asked, whose verifier it is checked against (PKCE).
 *
 * The address, and not a bare yes, so a new account's link is not taken for a reset asked for before
 * it. Settled by the link that comes, by signing in or out, and by signing up with another address.
 * Signing up with the same one settles nothing: the account is there, and the server dropped its
 * password at the press and takes no other.
 *
 * A keychain that will not answer is read as nobody's: the diver is signed in without the form, and
 * asks again, rather than losing the sign-in too.
 */
const KEY = 'ponor-reset-asked';

/** The auth server keeps an address in small letters, whatever was typed. */
const plain = (email: string) => email.trim().toLowerCase();

export async function rememberReset(email: string): Promise<void> {
  try {
    await sessionStore.setItem(KEY, plain(email));
  } catch {
    // See above: read as nobody's.
  }
}

export async function forgetReset(): Promise<void> {
  try {
    await sessionStore.removeItem(KEY);
  } catch {
    // It stays until the next reset, or the next link, settles it.
  }
}

/** Whether a new password was asked for here, and by the account with this address. */
export async function resetAskedFor(email: string | undefined): Promise<'this' | 'another' | 'nobody'> {
  let asked: string | null;
  try {
    asked = (await sessionStore.getItem(KEY)) ?? null;
  } catch {
    asked = null;
  }
  if (asked === null) return 'nobody';
  return email !== undefined && plain(email) === asked ? 'this' : 'another';
}

/**
 * Whether the mail last asked for here was a reset by a build before #176, which kept no note. auth-js
 * marks the verifier of one (`"<verifier>/recovery"`), and deletes it with the exchange, so this is
 * asked before. Its key is the client's own, read from where auth-js keeps it.
 */
export async function oldResetAsked(client: SupabaseClient): Promise<boolean> {
  const { storageKey } = client.auth as unknown as { readonly storageKey?: string };
  if (storageKey === undefined) return false;
  try {
    return ((await sessionStore.getItem(`${storageKey}-code-verifier`)) ?? '').includes('/recovery');
  } catch {
    return false;
  }
}
