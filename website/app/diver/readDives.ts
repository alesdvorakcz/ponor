/**
 * **The dives of whoever is signed in, read by their own browser** (#181): from Supabase, with the session the app
 * keeps there, so that they pass through nothing of the website's and no kept page can have them. They stay in
 * memory. A script of its own, brought only to somebody with a session: it has the sign-in library in it.
 */
import type { MergeRow } from '@app/domain/merges';
import { AuthClient, isAuthRetryableFetchError, type Session } from '@supabase/auth-js';

import { sessionKey } from '../session';
import { type Diver, type DiveOfDiver, diverOf } from './diver';

/** Where the dives are and the public key, which opens nothing without a session. */
export interface DivesAt {
  url: string;
  key: string;
}

/** As many rows as the server gives at once. */
const PAGE = 1_000;
const COLUMNS = 'id,date,time_in,manual_order,created_at,site_id,site_name,max_depth_m,duration_min';

interface DiveRow {
  id: string;
  date: string;
  time_in: string | null;
  manual_order: number | null;
  created_at: string;
  site_id: string | null;
  site_name: string | null;
  max_depth_m: number | null;
  duration_min: number | null;
}

/** One for the page, as the library asks: it warns of a second. Not after a session it could not renew for want of a
 * connection: it remembers that for a minute, and would not ask again when the connection is back. */
let auth: InstanceType<typeof AuthClient> | null = null;

/** The session, renewed when it has run out, as another tab of the app would do it; null when it is over. */
async function sessionOf({ url, key }: DivesAt): Promise<Session | null> {
  auth ??= new AuthClient({
    url: `${url}/auth/v1`,
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    storageKey: sessionKey(url),
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
    // It is asked once. Nothing here is to go on renewing it, which is the app's to do.
    autoRefreshToken: false,
  });
  const mine = auth;
  try {
    const { data, error } = await mine.getSession();
    // Not reached is not refused: the session stays, and the next try may do.
    if (error !== null && isAuthRetryableFetchError(error)) {
      auth = null;
      throw new Error('The session could not be renewed');
    }
    return data.session;
  } finally {
    // What it listens with, and nothing else: it can be asked again.
    await mine.dispose();
  }
}

/** Null when nobody is signed in after all. Fails when somebody is and the dives did not come. */
export async function readDives(where: DivesAt, signal: AbortSignal): Promise<Diver | null> {
  signal.throwIfAborted();
  const session = await sessionOf(where);
  signal.throwIfAborted();
  if (session === null) return null;
  const user = session.user.id;

  /** Every row there is, however many answers that takes. Told apart by the last id and not by a count of rows, which moves when a dive is added meanwhile. */
  const all = async <T extends { id: string }>(table: string, columns: string, which: Record<string, string>): Promise<T[]> => {
    const rows: T[] = [];
    for (;;) {
      const last = rows.at(-1)?.id;
      const search = new URLSearchParams({ select: columns, ...which, ...(last === undefined ? {} : { id: `gt.${last}` }), order: 'id', limit: String(PAGE) });
      const answer = await fetch(`${where.url}/rest/v1/${table}?${search}`, {
        headers: { apikey: where.key, Authorization: `Bearer ${session.access_token}`, Prefer: 'count=exact' },
        signal,
      });
      // The address and the headers are not for a log.
      if (!answer.ok) throw new Error(`${table} answered ${answer.status}`);
      const more = (await answer.json()) as T[];
      rows.push(...more);
      // How many there were from here on. Without it the next answer, an empty one, says that this was the last.
      const left = Number(/\/(\d+)$/.exec(answer.headers.get('content-range') ?? '')?.[1] ?? Infinity);
      if (more.length === 0 || more.length >= left) return rows;
    }
  };

  const [dives, [profile], merged] = await Promise.all([
    all<DiveRow>('dives', COLUMNS, { user_id: `eq.${user}`, deleted_at: 'is.null' }),
    all<{ id: string; dives_before: number | null }>('profiles', 'id,dives_before', { id: `eq.${user}` }),
    all<{ id: string; status: MergeRow['status']; merged_into: string | null }>('dive_sites', 'id,status,merged_into', { status: 'eq.merged' }),
  ]);
  return diverOf({
    user,
    dives: dives.map(
      (row): DiveOfDiver => ({
        id: row.id,
        date: row.date,
        timeIn: row.time_in,
        manualOrder: row.manual_order,
        createdAt: row.created_at,
        siteId: row.site_id,
        siteName: row.site_name,
        maxDepthM: row.max_depth_m,
        durationMin: row.duration_min,
      }),
    ),
    divesBefore: profile?.dives_before,
    merges: merged.map(({ id, status, merged_into }) => ({ id, status, mergedInto: merged_into })),
  });
}
