import { isAuthRetryableFetchError, type Session, type SupabaseClient } from '@supabase/supabase-js';

/**
 * A client held to one account, or to nobody (#186). The functions that push a logbook or pull one take
 * this and not the app's client, so a caller has to say whose it is before it compiles. Deleting an
 * account goes through it too (#189, `deleteAccount` in `cloud/auth.ts`).
 */
export interface AccountClient {
  readonly rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ readonly data: unknown; readonly error: unknown }>;
  /** Whether a request found the session changed. It stays so: that sync is over. */
  readonly lost: () => boolean;
}

/**
 * Whether `getSession` answered none only because there was no signal to renew it. The session is still
 * there, so nobody has left. supabase-js gives any other failed renewal as none too, with another error,
 * and by then the session is gone: the server refused it, or another tab signed out.
 */
export function couldNotRenew(session: Session | null, error: unknown): boolean {
  return session === null && isAuthRetryableFetchError(error);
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
 * - **No signal to renew the session** (`couldNotRenew`): an ordinary failure, which the engine tries
 *   again.
 */
export function accountClient(client: SupabaseClient, accountId: string): AccountClient {
  let lost = false;
  return {
    lost: () => lost,
    rpc: async (fn, args) => {
      if (lost) throw new Error(`${fn}: this sync has lost its account`);
      const { data, error } = await client.auth.getSession();
      const { session } = data;
      if (couldNotRenew(session, error)) throw new Error(`${fn}: the session could not be renewed`, { cause: error });
      if (session?.user.id !== accountId) {
        lost = true;
        throw new Error(`${fn}: this sync has lost its account`);
      }
      return client.rpc(fn, args).setHeader('Authorization', `Bearer ${session.access_token}`);
    },
  };
}

/**
 * **Holds a guest's download to nobody.** `pull_catalogue` needs no session, but it runs as its caller:
 * to somebody signed in it also gives the places only they may see. The logbook here may be one an
 * account left behind (#115), whose claim then refuses whoever has signed in, and nothing would take
 * those places out of it again.
 *
 * There is no token to send for nobody, so this looks **after** the answer, where `accountClient` looks
 * before the request: an answer that comes back to a session may have gone out with its token, and is not
 * handed over. The page is asked for again by whichever cycle comes next.
 */
export function guestClient(client: SupabaseClient): AccountClient {
  let lost = false;
  return {
    lost: () => lost,
    rpc: async (fn, args) => {
      const answer = await client.rpc(fn, args);
      const { data } = await client.auth.getSession();
      if (data.session !== null) {
        lost = true;
        throw new Error(`${fn}: somebody has signed in`);
      }
      return answer;
    },
  };
}
