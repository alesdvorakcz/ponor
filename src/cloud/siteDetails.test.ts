import type { SupabaseClient } from '@supabase/supabase-js';

import { readSiteDetails, storeSiteDetails } from '../db/siteDetailsCache';
import { createTestDb, type TestDb } from '../db/testDb';
import { fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { fetchSiteDetails, SITE_DETAILS_RPC } from './siteDetails';

/**
 * Fetching a site's researched detail (#91): one call to `site_details`, its answer cached, the
 * cache left alone when the call fails — a page shows the last copy offline.
 */

let db: TestDb;
let server: FakeSyncServer;
beforeEach(() => {
  db = createTestDb();
  server = new FakeSyncServer();
});

const DOCUMENT = { site_id: 'site-1', history: { text: 'Sunk in 1912.', sources: [1] } };
const asClient = (client: unknown) => client as SupabaseClient;

describe('fetching a site\'s researched detail (#91)', () => {
  it('calls site_details with p_site_id', async () => {
    server.putSiteDetails('site-1', DOCUMENT);
    await fetchSiteDetails(asClient(fakeSupabaseClient(server)), db, 'site-1');

    expect(SITE_DETAILS_RPC).toBe('site_details');
    expect(server.calls).toEqual([{ rpc: 'site_details', args: { p_site_id: 'site-1' } }]);
  });

  it('fetches as a guest and caches the answer', async () => {
    server.putSiteDetails('site-1', DOCUMENT);
    const fetched = await fetchSiteDetails(asClient(fakeSupabaseClient(server, { session: null })), db, 'site-1');

    expect(fetched?.history).toEqual({ text: 'Sunk in 1912.', sources: [1] });
    expect((await readSiteDetails(db, 'site-1'))?.history).toEqual({ text: 'Sunk in 1912.', sources: [1] });
  });

  it('forgets the cached copy when the server has none any more', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');

    expect(await fetchSiteDetails(asClient(fakeSupabaseClient(server)), db, 'site-1')).toBeNull();
    expect(await readSiteDetails(db, 'site-1')).toBeNull();
  });

  it('keeps the cache when the call fails', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');
    server.refusal = { message: 'offline', code: 'PGRST000' };

    await expect(fetchSiteDetails(asClient(fakeSupabaseClient(server)), db, 'site-1')).rejects.toThrow(
      'site_details: the server refused the call',
    );
    expect((await readSiteDetails(db, 'site-1'))?.history).toEqual({ text: 'Sunk in 1912.', sources: [1] });
  });

  it('keeps the cache when the answer is not a document for this site', async () => {
    await storeSiteDetails(db, 'site-1', DOCUMENT, '2026-12-01T10:00:00.000Z');
    server.putSiteDetails('site-1', { site_id: 'another-site' });

    await expect(fetchSiteDetails(asClient(fakeSupabaseClient(server)), db, 'site-1')).rejects.toThrow(
      'site_details: the server answered with no document for this site',
    );
    expect((await readSiteDetails(db, 'site-1'))?.history).toEqual({ text: 'Sunk in 1912.', sources: [1] });
  });
});
