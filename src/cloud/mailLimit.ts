import type { SupabaseClient } from '@supabase/supabase-js';

/** The two mails the auth server sends a diver: a new account's, and a new password's. */
export type LimitedMail = 'confirm' | 'reset';

/** File 14's one function a client may call (`supabase/migrations/20260902091300_mail.sql`). */
export const MAIL_LIMIT_RPC = 'mail_limit_reached';

/** How long a press waits to hear about the limit before it goes ahead without knowing. */
export const MAIL_LIMIT_TIMEOUT_MS = 3000;

/**
 * **Whether today's mails are used up, as far as this mail is concerned** (#14). The provider sends
 * a hundred a day for nothing and refuses the rest, and a refused confirmation means no account, so
 * the app asks before it offers a form and again before it sends.
 *
 * **Asked before, never worked out after.** The auth server may send its mails in the background,
 * and then a refused one reads as sent: nothing in the answer to a sign-up says otherwise. Asking
 * first works either way, and gives every address the same answer.
 *
 * **Three answers, because *not known* is its own.** `null` is no signal, a server without file 14
 * (PGRST202), an answer in a shape this build does not know, or none within
 * `MAIL_LIMIT_TIMEOUT_MS`. It never closes anything — a form taken away over a lost signal would
 * stop a sign-up that could work — and never opens what a real answer closed. Never rejects.
 */
export async function mailLimitReached(client: SupabaseClient, mail: LimitedMail): Promise<boolean | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MAIL_LIMIT_TIMEOUT_MS);
  });
  try {
    return await Promise.race([ask(client, mail), gaveUp]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function ask(client: SupabaseClient, mail: LimitedMail): Promise<boolean | null> {
  const { data, error } = await client.rpc(MAIL_LIMIT_RPC, { p_mail: mail });
  return error === null && typeof data === 'boolean' ? data : null;
}
