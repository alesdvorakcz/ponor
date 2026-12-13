import type { SupabaseClient } from '@supabase/supabase-js';

/** What the sync asks the server through: supabase-js's own `rpc`, or an account's (below). */
export interface RpcClient {
  readonly rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ readonly data: unknown; readonly error: unknown }>;
}

/**
 * A client whose every request is one account's (#186). The functions that send a logbook or write one
 * take this and not the app's client, so a caller has to say whose it is before it compiles.
 */
export interface AccountClient extends RpcClient {
  /** Whether a request found the session gone, or another account's. It stays so: that sync is over. */
  readonly lost: () => boolean;
}

/**
 * **Ties every request of a sync to the account it was claimed for** (#186, DESIGN.md §7.4).
 *
 * The claim (`cloud/claim.ts`) compares the session with the phone's logbook once, before anything
 * goes up or comes down. supabase-js then reads the session again for each request's token, so a
 * sign-in as somebody else while a sync ran gave the rest of it to that account: dives the server had
 * never seen were stored as theirs and marked as sent here, and their dives were written into this
 * logbook. In a browser another tab makes such a sign-in, the one a mail's link opens (#173).
 *
 * **The session is read before each request, and the request carries the token of the session that was
 * read.** supabase-js leaves an `Authorization` header alone when there is one. Comparing alone would
 * leave the same gap, only shorter: it reads the session once more as it sends.
 *
 * - **The same account**, whatever its token: a renewed one is no change.
 * - **Another account, or nobody**: the request is not sent, it throws, and so does every later one,
 *   even if the first account is back by then. What was on its way was this account's, so its answer
 *   is still written; what had not gone up keeps its flags.
 * - **A session that could not be renewed** (no signal, and the token has run out) comes back as none
 *   *and an error*. Nobody has left, so it is an ordinary failure, which the engine tries again.
 */
export function accountClient(client: SupabaseClient, accountId: string): AccountClient {
  let lost = false;
  return {
    lost: () => lost,
    rpc: async (fn, args) => {
      if (lost) throw new Error(`${fn}: this sync has lost its account`);
      const { data, error } = await client.auth.getSession();
      const { session } = data;
      if (session === null && error) throw new Error(`${fn}: the session could not be renewed`, { cause: error });
      if (session?.user.id !== accountId) {
        lost = true;
        throw new Error(`${fn}: this sync has lost its account`);
      }
      return client.rpc(fn, args).setHeader('Authorization', `Bearer ${session.access_token}`);
    },
  };
}
