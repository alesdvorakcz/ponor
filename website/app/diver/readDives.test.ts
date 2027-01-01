// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ANNA, answerDiver, BEN, dive, FAKE_URL, type FakeTables, session } from '../../test/fakeDiver';
import { sessionKey } from '../session';
import { readDives } from './readDives';

const KEY = sessionKey(FAKE_URL);
const SITE = '18100000-0000-4000-8000-0000000000a1';
const AT = { path: '/site/kelpstone-0000000000a1', name: 'Kelpstone' };
const WHERE = { url: FAKE_URL, key: 'public' };

describe('reading a signed-in diver’s dives (#181)', () => {
  let tables: FakeTables;
  let asked: URL[];
  let how: { refuses?: boolean };
  const read = () => readDives(WHERE, new AbortController().signal);
  const signIn = (user = ANNA, lasts?: number) => localStorage.setItem(KEY, JSON.stringify(session(user, lasts)));

  beforeEach(() => {
    localStorage.clear();
    tables = { dives: [], profiles: [], dive_sites: [] };
    asked = [];
    how = {};
    vi.stubGlobal('fetch', async (address: string | URL | Request, init?: RequestInit) => {
      const url = new URL(address instanceof Request ? address.url : address);
      asked.push(url);
      const { status, body, headers } = answerDiver(tables, url.href, new Headers(init?.headers), how);
      return new Response(JSON.stringify(body), { status, headers });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks for their own live dives, the count before Ponor and the merges, and for no more than that says', async () => {
    signIn();
    tables.dives = [dive({ site_id: SITE }), dive({ site_id: SITE, deleted_at: '2026-06-01T00:00:00Z' }), dive({ site_id: SITE, user_id: BEN })];
    tables.profiles = [{ id: ANNA, dives_before: 40 }, { id: BEN, dives_before: 7 }];
    const diver = await read();
    expect(diver?.user).toBe(ANNA);
    expect(diver?.divesAt(AT).map(({ about }) => about)).toEqual(['#41']);

    const of = (table: string) => asked.find(({ pathname }) => pathname === `/rest/v1/${table}`)?.searchParams;
    // The server's own rule gives nobody else's. Asked for by name as well, *yours* stays true if that rule ever lets more be read.
    expect(of('dives')?.get('user_id')).toBe(`eq.${ANNA}`);
    expect(of('dives')?.get('deleted_at')).toBe('is.null');
    expect(of('dives')?.get('select')?.split(',').sort()).toEqual(['created_at', 'date', 'duration_min', 'id', 'manual_order', 'max_depth_m', 'site_id', 'site_name', 'time_in']);
    expect(of('profiles')?.get('select')).toBe('id,dives_before');
    expect(asked).toHaveLength(3);
  });

  it('reads on until it has them all', async () => {
    signIn();
    tables.dives = Array.from({ length: 2_345 }, (_, at) => dive({ date: `20${String(10 + (at % 15)).padStart(2, '0')}-01-01`, site_id: at % 5 === 0 ? SITE : null }));
    const diver = await read();
    expect(diver?.at(AT)).toBe(469);
    expect(asked.filter(({ pathname }) => pathname === '/rest/v1/dives')).toHaveLength(3);
  });

  it('counts a dive at the site that took its own over', async () => {
    signIn();
    const old = '18100000-0000-4000-8000-0000000000d1';
    tables.dives = [dive({ site_id: old })];
    tables.dive_sites = [{ id: old, status: 'merged', merged_into: SITE }, { id: SITE, status: 'active', merged_into: null }];
    expect((await read())?.at(AT)).toBe(1);
  });

  it('is somebody with no dive too', async () => {
    signIn();
    expect((await read())?.at(AT)).toBe(0);
  });

  it('renews a session that has run out, and keeps the new one for the app', async () => {
    signIn(ANNA, -60);
    tables.dives = [dive({ site_id: SITE })];
    expect((await read())?.at(AT)).toBe(1);
    expect(asked[0]?.pathname).toBe('/auth/v1/token');
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').expires_at).toBeGreaterThan(Date.now() / 1_000);
  });

  /** The library remembers for a minute that a session could not be renewed, and would say so again without asking. */
  it('asks anew once the connection is back, when the session could not be renewed without it', async () => {
    vi.useFakeTimers();
    signIn(ANNA, -60);
    tables.dives = [dive({ site_id: SITE })];
    const online = globalThis.fetch;
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const first = read().then(() => 'came', (error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await first).toBe('The session could not be renewed');
    expect(localStorage.getItem(KEY)).not.toBeNull();
    vi.stubGlobal('fetch', online);
    const second = read();
    await vi.advanceTimersByTimeAsync(100);
    expect((await second)?.at(AT)).toBe(1);
    vi.useRealTimers();
  });

  it('is nobody when the server will not renew it', async () => {
    signIn(ANNA, -60);
    how = { refuses: true };
    expect(await read()).toBeNull();
    expect(asked.every(({ pathname }) => pathname === '/auth/v1/token')).toBe(true);
  });

  it('is nobody without a session, and asks nothing', async () => {
    expect(await read()).toBeNull();
    expect(asked).toEqual([]);
  });

  it('fails when the server does, and leaves the session to the app', async () => {
    signIn();
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
    await expect(read()).rejects.toThrow('dives answered 503');
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it('says nothing of where it asked when it fails', async () => {
    signIn();
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    await expect(read()).rejects.toThrow(/^(?!.*(supabase|access-|public))/);
  });

  it('asks nothing more once it is let go of', async () => {
    signIn();
    const leave = new AbortController();
    leave.abort(new Error('left'));
    await expect(readDives(WHERE, leave.signal)).rejects.toThrow('left');
    expect(asked).toEqual([]);
  });
});
