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

  it('does not take a session that could not be renewed for one that ended', async () => {
    const { client, sent } = clientReading(signedIn(null, new Error('fetch failed')), signedIn(sessionOf(JANA)));
    const own = accountClient(client, JANA);

    await expect(own.rpc('push_changes', {})).rejects.toThrow(/could not be renewed/);
    expect(own.lost()).toBe(false);

    await own.rpc('push_changes', {});
    expect(sent).toHaveLength(1);
  });
});
