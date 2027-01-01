/**
 * **Supabase as a signed-in diver's browser sees it** (#181): what it is asked of a session and of the three
 * tables, with the server's own rule that a diver reads their own rows, a thousand at most. Every dive is made up.
 */
export const FAKE_URL = 'https://diver.supabase.co';
export const ANNA = '19100000-0000-4000-8000-00000000000a';
export const BEN = '19100000-0000-4000-8000-00000000000b';
const MOST = 1_000;

export interface DiveRow {
  id: string;
  user_id: string;
  date: string;
  time_in: string | null;
  manual_order: number | null;
  created_at: string;
  site_id: string | null;
  site_name: string | null;
  max_depth_m: number | null;
  duration_min: number | null;
  deleted_at: string | null;
}

let made = 0;
/** A dive of Anna's, with an id after all before it. */
export function dive(columns: Partial<DiveRow> = {}): DiveRow {
  made += 1;
  return {
    id: `19200000-0000-4000-8000-${String(made).padStart(12, '0')}`,
    user_id: ANNA, date: '2026-05-12', time_in: null, manual_order: null, created_at: '2026-05-12T10:00:00.000Z',
    site_id: null, site_name: null, max_depth_m: null, duration_min: null, deleted_at: null, ...columns,
  };
}

export interface FakeTables {
  dives: DiveRow[];
  profiles: { id: string; dives_before: number | null }[];
  dive_sites: { id: string; status: string; merged_into: string | null }[];
}

/** A session as the library keeps it. `lasts` in seconds; one that has run out is below zero. */
export const session = (user: string, lasts = 3_600) => ({
  access_token: `access-${user}`,
  refresh_token: `refresh-${user}`,
  token_type: 'bearer',
  expires_in: lasts,
  expires_at: Math.floor(Date.now() / 1_000) + lasts,
  user: { id: user, email: 'somebody@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
});

type Answer = { status: number; body: unknown; headers?: Record<string, string> };

/** What the two conditions the website asks with mean. */
const kept = (row: object, name: string, wanted: string): boolean => {
  const value = (row as Record<string, unknown>)[name];
  if (wanted === 'is.null') return value === null;
  const [, how, what = ''] = /^(eq|gt)\.(.*)$/.exec(wanted) ?? [];
  if (how === 'eq') return String(value) === what;
  if (how === 'gt') return String(value) > what;
  throw new Error(`The fake does not know ${name}=${wanted}`);
};

/** One question. `refuses` says that a session may not be renewed. */
export function answerDiver(tables: FakeTables, address: string, headers: Headers, { refuses = false } = {}): Answer {
  const { pathname, searchParams } = new URL(address);
  if (headers.get('apikey') === null) return { status: 401, body: { message: 'No API key found in request' } };
  if (pathname === '/auth/v1/token') {
    if (refuses) return { status: 400, body: { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } };
    return { status: 200, body: session(ANNA) };
  }

  const table = /^\/rest\/v1\/(dives|profiles|dive_sites)$/.exec(pathname)?.[1] as keyof FakeTables | undefined;
  const who = /^Bearer access-(.+)$/.exec(headers.get('authorization') ?? '')?.[1];
  if (table === undefined) return { status: 404, body: { message: `No ${pathname}` } };
  if (who === undefined) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };

  const mine = (row: object) => table === 'dive_sites' || (row as { user_id?: string; id: string })[table === 'dives' ? 'user_id' : 'id'] === who;
  const columns = (searchParams.get('select') ?? '*').split(',');
  const rows = (tables[table] as object[])
    .filter(mine)
    .filter((row) => [...searchParams].every(([name, wanted]) => ['select', 'order', 'limit'].includes(name) || kept(row, name, wanted)))
    .sort((a, b) => ((a as { id: string }).id < (b as { id: string }).id ? -1 : 1));
  const page = rows.slice(0, Math.min(Number(searchParams.get('limit') ?? MOST), MOST));
  const counted = headers.get('prefer')?.includes('count=exact') ? String(rows.length) : '*';
  return {
    status: page.length < rows.length ? 206 : 200,
    body: page.map((row) => Object.fromEntries(columns.map((name) => [name, (row as Record<string, unknown>)[name]]))),
    headers: { 'content-range': `${page.length === 0 ? '*' : `0-${page.length - 1}`}/${counted}` },
  };
}
