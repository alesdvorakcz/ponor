import { createClient, type Session } from '@supabase/supabase-js';

import { accountClient } from './accountClient';

/**
 * **A request of a sync carries the token of the account it was checked against (#186).** The client
 * here is supabase-js's own, with only the network and the session replaced: what is tested is that it
 * sends the token it was given and does not read the session again for another.
 */

const JANA = '11111111-1111-7111-8111-111111111111';
const PETR = '22222222-2222-7222-8222-222222222222';

const sessionOf = (id: string, token = `token-of-${id}`) => ({ user: { id }, access_token: token }) as Session;

type Read = { data: { session: Session | null }; error: unknown };
const signedIn = (session: Session | null, error: unknown = null): Read => ({ data: { session }, error });

/** supabase-js over a session that answers each read in turn; the last answer stays. */
function clientReading(...reads: readonly Read[]) {
  const sent: { url: string; authorization: string | null }[] = [];
  const client = createClient('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        sent.push({ url: String(input), authorization: new Headers(init?.headers).get('Authorization') });
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    },
  });
  let read = 0;
  jest.spyOn(client.auth, 'getSession').mockImplementation((async () => reads[Math.min(read++, reads.length - 1)]) as never);
  return { client, sent };
}

describe('a client for one account (#186)', () => {
  it('sends the token it has just checked, even when somebody else signs in before the request goes out', async () => {
    const { client, sent } = clientReading(signedIn(sessionOf(JANA)), signedIn(sessionOf(PETR)));

    expect(await accountClient(client, JANA).rpc('push_changes', {})).toMatchObject({ data: { ok: true }, error: null });

    expect(sent).toEqual([
      { url: 'https://example.supabase.co/rest/v1/rpc/push_changes', authorization: `Bearer token-of-${JANA}` },
    ]);
  });

  it('takes a renewed token of the same account', async () => {
    const { client, sent } = clientReading(signedIn(sessionOf(JANA, 'renewed')));
    const own = accountClient(client, JANA);

    await own.rpc('pull_changes', {});

    expect(sent.map((request) => request.authorization)).toEqual(['Bearer renewed']);
    expect(own.lost()).toBe(false);
  });

  it.each([
    ['another account is signed in', signedIn(sessionOf(PETR))],
    ['nobody is', signedIn(null)],
  ])('sends nothing when %s, then or later', async (_when, found) => {
    const { client, sent } = clientReading(found, signedIn(sessionOf(JANA)));
    const own = accountClient(client, JANA);

    await expect(own.rpc('push_changes', {})).rejects.toThrow(/lost its account/);
    expect(own.lost()).toBe(true);

    // The session is the first account's again, and this sync is over all the same.
    await expect(own.rpc('pull_changes', {})).rejects.toThrow(/lost its account/);
    expect(sent).toEqual([]);
  });

  // The token has run out, and supabase-js asks the server for a new one before it answers.
  describe('when the session has to be renewed', () => {
    let warned: jest.SpyInstance;
    beforeEach(() => {
      jest.useFakeTimers();
      // supabase-js says in the console what its answer says too.
      warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => {
      warned.mockRestore();
      jest.useRealTimers();
    });

    /** supabase-js whole, over a stored session that has run out and a server that answers `renewal`. */
    function clientRenewing(renewal: () => Promise<Response>) {
      const key = 'sb-example-auth-token';
      const past = Math.floor(Date.now() / 1000) - 60;
      const stored = new Map([[key, JSON.stringify({ ...sessionOf(JANA), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: past })]]);
      const requests: string[] = [];
      const client = createClient('https://example.supabase.co', 'sb_publishable_test', {
        auth: {
          autoRefreshToken: false,
          storage: {
            getItem: (name: string) => stored.get(name) ?? null,
            setItem: (name: string, value: string) => void stored.set(name, value),
            removeItem: (name: string) => void stored.delete(name),
          },
        },
        global: {
          fetch: async (input) => {
            const { pathname } = new URL(String(input));
            requests.push(pathname);
            return pathname === '/auth/v1/token' ? renewal() : new Response('{}', { status: 200 });
          },
        },
      });
      return { client, requests };
    }

    /** It tries for half a minute before it gives up. */
    async function failing(request: PromiseLike<unknown>): Promise<string> {
      const outcome = Promise.resolve(request).then(
        () => 'sent',
        (error: Error) => error.message,
      );
      await jest.advanceTimersByTimeAsync(40_000);
      return outcome;
    }

    it('fails without a signal, and the account is not lost', async () => {
      const { client, requests } = clientRenewing(async () => {
        throw new TypeError('Network request failed');
      });
      const own = accountClient(client, JANA);

      expect(await failing(own.rpc('push_changes', {}))).toMatch(/could not be renewed/);
      expect(own.lost()).toBe(false);
      expect(requests.every((path) => path === '/auth/v1/token')).toBe(true);

      // The answer it keeps for a minute, without asking again.
      const asked = requests.length;
      expect(await failing(own.rpc('push_changes', {}))).toMatch(/could not be renewed/);
      expect(requests).toHaveLength(asked);
    });

    it('is over when the server refuses the renewal', async () => {
      const { client, requests } = clientRenewing(
        async () =>
          new Response(JSON.stringify({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
      );
      const own = accountClient(client, JANA);

      expect(await failing(own.rpc('push_changes', {}))).toMatch(/lost its account/);
      expect(own.lost()).toBe(true);
      expect(requests).toEqual(['/auth/v1/token']);
    });
  });
});
