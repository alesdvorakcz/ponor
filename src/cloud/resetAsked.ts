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

async function read(): Promise<string | null> {
  try {
    return (await sessionStore.getItem(KEY)) ?? null;
  } catch {
    return null;
  }
}

/** Keeps the note as it is now. `putBack` answers whether there was one to put back. */
export async function keepReset(): Promise<{ putBack: () => Promise<boolean> }> {
  const kept = await read();
  return {
    putBack: async () => {
      if (kept !== null) await rememberReset(kept);
      return kept !== null;
    },
  };
}

/** Whether a new password was asked for here, and by the account with this address. */
export async function resetAskedFor(email: string | undefined): Promise<'this' | 'another' | 'nobody'> {
  const asked = await read();
  if (asked === null) return 'nobody';
  return email !== undefined && plain(email) === asked ? 'this' : 'another';
}

/** The last address a mail was asked for, and when, for as long as the auth server would refuse it. */
const SENT_KEY = 'ponor-reset-sent';
const MINUTE_MS = 60_000;

/**
 * Notes that a mail for this address was asked for and the screen said so, whether or not there is an
 * account to send one to: the answer to a second press must not tell the two apart.
 */
export async function noteAsked(email: string): Promise<void> {
  try {
    await sessionStore.setItem(SENT_KEY, JSON.stringify({ email: plain(email), at: Date.now() }));
  } catch {
    // Then the server is the one to refuse the second press, as it always was.
  }
}

/** Whether a mail for this address was asked for here less than a minute ago. */
export async function askedWithinTheMinute(email: string): Promise<boolean> {
  try {
    const { email: last, at } = (JSON.parse((await sessionStore.getItem(SENT_KEY)) ?? 'null') ?? {}) as Record<string, unknown>;
    const since = typeof at === 'number' ? Date.now() - at : -1;
    return last === plain(email) && since >= 0 && since < MINUTE_MS;
  } catch {
    return false;
  }
}
