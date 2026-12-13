import type { SupabaseClient } from '@supabase/supabase-js';

import { sessionStore } from './sessionStore';

/**
 * **The verifier a mail's link is checked against** (PKCE, `cloud/supabase.ts`), where auth-js keeps the
 * one of the mail last asked for: beside the session, under the client's own key.
 *
 * auth-js is careless with it in two ways (2.119.2). It writes a new one over it before it asks for a
 * mail, and it deletes whatever is there after any request that failed, one the server never heard of
 * included. So a link that had no answer could never be tried again (#173), and *Forgot password?*
 * pressed a second time within the minute, which the server refuses, killed the link already on its way
 * (#176). Whoever makes such a request keeps the verifier first and puts it back if it fails.
 *
 * A store that will not answer, or a client with no key, is read as no verifier and never thrown over.
 */
function keyOf(client: SupabaseClient): string | undefined {
  const { storageKey } = client.auth as unknown as { readonly storageKey?: string };
  return storageKey === undefined ? undefined : `${storageKey}-code-verifier`;
}

async function read(key: string | undefined): Promise<string | null> {
  if (key === undefined) return null;
  try {
    return (await sessionStore.getItem(key)) ?? null;
  } catch {
    return null;
  }
}

/** Keeps the verifier that is there now, and answers the way to put it back. */
export async function keepVerifier(client: SupabaseClient): Promise<() => Promise<void>> {
  const key = keyOf(client);
  const kept = await read(key);
  return async () => {
    if (key === undefined || kept === null) return;
    try {
      await sessionStore.setItem(key, kept);
    } catch {
      // As it is without this: the link fails, and says to ask for a new one.
    }
  };
}

/** Whether the mail last asked for was a reset by a build before #176, which left no note of its own
 * (`resetAsked.ts`). auth-js marks the verifier of one: `"<verifier>/recovery"`. */
export async function askedByOldReset(client: SupabaseClient): Promise<boolean> {
  return ((await read(keyOf(client))) ?? '').includes('/recovery');
}
