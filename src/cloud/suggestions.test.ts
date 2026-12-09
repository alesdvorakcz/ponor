import type { SupabaseClient } from '@supabase/supabase-js';

import { saveOwnChanges } from '../db/placeVersions';
import { queueSuggestion, queuedSuggestions } from '../db/suggestionQueue';
import { createTestDb, type TestDb } from '../db/testDb';
import type { DiveSite } from '../domain/types';
import { fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { isPermanentRefusal, sendQueuedSuggestions, SUGGEST_RPC } from './suggestions';
import { pushPendingRows } from './sync';

/**
 * **Sending the queue (#54, strip 5).** The database is real; the server is the fake, which follows the
 * real `suggest_*_edit` functions' idempotence and refusals.
 */

let db: TestDb;
let server: FakeSyncServer;
let client: SupabaseClient;

const PUBLIC_SITE = '33333333-3333-7333-8333-333333333333';
const OTHER_SITE = '44444444-4444-7444-8444-444444444444';
const PUBLIC_CENTER = '55555555-5555-7555-8555-555555555555';

beforeEach(() => {
  db = createTestDb();
  server = new FakeSyncServer();
  client = fakeSupabaseClient(server) as unknown as SupabaseClient;
  const approved = { status: 'active', approved_at: '2026-09-02T08:00:00.000Z', created_by: 'someone-else' };
  server.seed('dive_sites', { id: PUBLIC_SITE, name: 'Kotelna', ...approved });
  server.seed('dive_sites', { id: OTHER_SITE, name: 'Lom', ...approved });
  server.seed('dive_centers', { id: PUBLIC_CENTER, name: 'Aqua', ...approved });
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('what is a refusal a retry cannot fix', () => {
  it('is the three the suggest functions raise for the place or the fields', () => {
    expect(['23503', '22023', '42703'].map(isPermanentRefusal)).toEqual([true, true, true]);
  });

  it('is not no-user, no signal or anything unknown', () => {
    expect(['28000', '57014', 'PGRST301', '', undefined].map(isPermanentRefusal)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('names one RPC per kind of place', () => {
    expect(SUGGEST_RPC).toEqual({ site: 'suggest_site_edit', center: 'suggest_center_edit' });
  });
});

describe('sendQueuedSuggestions', () => {
  it('sends a site and a centre suggestion with their ids, and empties the queue', async () => {
    const siteId = await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { name: 'Kotelna 2' }, note: 'Spelling' });
    await tick();
    const centerId = await queueSuggestion(db, { kind: 'center', placeId: PUBLIC_CENTER, fields: {}, note: 'Moved' });

    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(2);

    expect(server.calls.map((call) => call.rpc)).toEqual(['suggest_site_edit', 'suggest_center_edit']);
    expect(server.calls[0]?.args).toEqual({
      p_id: siteId,
      p_site_id: PUBLIC_SITE,
      p_fields: { name: 'Kotelna 2' },
      p_note: 'Spelling',
    });
    expect(server.calls[1]?.args).toEqual({ p_id: centerId, p_center_id: PUBLIC_CENTER, p_fields: {}, p_note: 'Moved' });
    expect(server.edits('site').map((edit) => edit.id)).toEqual([siteId]);
    expect(server.edits('center').map((edit) => edit.id)).toEqual([centerId]);
    expect(await queuedSuggestions(db)).toEqual([]);
  });

  it('does nothing, and calls nothing, with an empty queue', async () => {
    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(0);
    expect(server.calls).toEqual([]);
  });

  /** The answer is lost on the way back, so the phone still holds the row and sends it again. */
  it('a lost answer files it once', async () => {
    const id = await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { name: 'Kotelna 2' }, note: null });
    const lost = { rpc: async (rpc: string, args: Record<string, unknown>) => {
      await server.call(rpc, args);
      return { data: null, error: { message: 'Network request failed' } };
    } } as unknown as SupabaseClient;

    await expect(sendQueuedSuggestions(db, lost)).rejects.toThrow();
    expect((await queuedSuggestions(db)).map((row) => row.id)).toEqual([id]);
    expect(server.edits('site')).toHaveLength(1);

    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(1);

    expect(server.edits('site')).toHaveLength(1);
    expect(await queuedSuggestions(db)).toEqual([]);
  });

  /** Review Focus 5. */
  it('a refusal drops it and the next one still goes', async () => {
    const hidden = server.row('dive_sites', OTHER_SITE);
    if (hidden === undefined) throw new Error('seed missing');
    server.seed('dive_sites', { ...hidden, status: 'hidden' });
    const bad = await queueSuggestion(db, { kind: 'site', placeId: OTHER_SITE, fields: { name: 'x' }, note: null });
    await tick();
    const good = await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { name: 'y' }, note: null });

    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(1);

    expect(server.calls.map((call) => call.args.p_id)).toEqual([bad, good]);
    expect(server.edits('site').map((edit) => edit.id)).toEqual([good]);
    expect(await queuedSuggestions(db)).toEqual([]);
  });

  it('drops one the server refuses for a field it may not propose, and one with nothing to send', async () => {
    await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { created_by: 'me' }, note: null });
    await tick();
    await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: {}, note: null });

    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(0);
    expect(await queuedSuggestions(db)).toEqual([]);
  });

  it('a retryable failure keeps it, keeps the order and stops', async () => {
    const first = await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { name: 'a' }, note: null });
    await tick();
    const second = await queueSuggestion(db, { kind: 'site', placeId: OTHER_SITE, fields: { name: 'b' }, note: null });
    server.refusal = { message: 'fetch failed' };

    await expect(sendQueuedSuggestions(db, client)).rejects.toThrow();

    // Stopped at the first: the second was never tried.
    expect(server.calls).toHaveLength(1);
    expect((await queuedSuggestions(db)).map((row) => row.id)).toEqual([first, second]);
  });

  // #55 (the final review): a version saved after this cycle's push read its part is still owed when its
  // suggestion comes up. Sent first, the suggestion would find no version to mark. So the sending stops
  // there, in order and without failing the cycle; the next cycle pushes the version, then sends.
  it('waits for an unsent version of the suggestion’s place, keeping the order, and does not fail', async () => {
    const kotelna = { id: PUBLIC_SITE, name: 'Kotelna', latitude: null, longitude: null } as unknown as DiveSite;
    const first = await queueSuggestion(db, { kind: 'site', placeId: OTHER_SITE, fields: { name: 'Lom 2' }, note: null });
    await tick();
    await saveOwnChanges(db, 'site', PUBLIC_SITE, { name: 'Kotelna 2' }, kotelna);
    const second = await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { name: 'Kotelna 2' }, note: null });
    await tick();
    const third = await queueSuggestion(db, { kind: 'center', placeId: PUBLIC_CENTER, fields: {}, note: 'Moved' });

    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(1);
    expect(server.calls.map((call) => call.args.p_id)).toEqual([first]);
    expect((await queuedSuggestions(db)).map((row) => row.id)).toEqual([second, third]);

    // The next cycle: the version goes up, and then the suggestion marks it.
    await pushPendingRows(db, client);
    await expect(sendQueuedSuggestions(db, client)).resolves.toBe(2);
    expect(await queuedSuggestions(db)).toEqual([]);
    expect(server.row('place_versions', PUBLIC_SITE)?.waiting).toEqual({ name: second });
  });

  it('an expired session (no user) is retryable', async () => {
    const id = await queueSuggestion(db, { kind: 'site', placeId: PUBLIC_SITE, fields: { name: 'a' }, note: null });
    server.noAccount = true;

    await expect(sendQueuedSuggestions(db, client)).rejects.toThrow();
    expect((await queuedSuggestions(db)).map((row) => row.id)).toEqual([id]);
  });
});
