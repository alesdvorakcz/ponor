import { renderHook, waitFor } from '@testing-library/react-native';
import { sql } from 'drizzle-orm';

import { siteDetailsCache } from '../db/schema';
import { storeSiteDetails } from '../db/siteDetailsCache';
import { createTestDb } from '../db/testDb';
import { useSiteDetails } from './useSiteDetails';

/**
 * **`useSiteDetails` — the site page's researched detail: saved copy first, fresh one after** (#93).
 *
 * `cloud/supabase` and `db/client` are native-backed singletons, so both are replaced: the client is
 * a fake whose `rpc` the test controls, the database a real in-memory one (so the copy really is
 * kept, replaced and forgotten by `fetchSiteDetails`).
 */
const mockState: { db: unknown; cloud: unknown } = { db: null, cloud: null };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockState.cloud;
  },
}));
jest.mock('../db/client', () => ({
  get db() {
    return mockState.db;
  },
}));

const SAVED_AT = '2026-12-01T10:00:00.000Z';
const doc = (siteId: string, text = 'Wall to 40 m') => ({
  site_id: siteId,
  highlights: [{ text, sources: [1] }],
});

type Answer = { data: unknown; error: unknown };
let rpc: jest.Mock;
beforeEach(() => {
  mockState.db = createTestDb();
  rpc = jest.fn();
  mockState.cloud = { configured: true, client: { rpc } };
});

const db = () => mockState.db as ReturnType<typeof createTestDb>;
const answer = (data: unknown): Answer => ({ data, error: null });

it('shows the saved copy while the fetch runs, then the fresh document', async () => {
  await storeSiteDetails(db(), 'site-1', doc('site-1', 'Old'), SAVED_AT);
  let resolve: (a: Answer) => void = () => {};
  rpc.mockReturnValue(new Promise<Answer>((r) => (resolve = r)));

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(result.current.kind).toBe('copy'));
  expect(result.current).toMatchObject({ kind: 'copy', offline: false, fetchedAt: SAVED_AT });

  resolve(answer(doc('site-1', 'New')));
  await waitFor(() => expect(result.current.kind).toBe('fresh'));
  expect(result.current).toMatchObject({ kind: 'fresh', details: { highlights: [{ text: 'New' }] } });
  expect(rpc).toHaveBeenCalledTimes(1);
});

it('answers fresh with no document when the server has none, and forgets the copy', async () => {
  await storeSiteDetails(db(), 'site-1', doc('site-1'), SAVED_AT);
  rpc.mockResolvedValue(answer(null));

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(result.current).toEqual({ kind: 'fresh', details: null }));
  expect(await db().select().from(siteDetailsCache)).toEqual([]);
});

it('shows the fresh document when the server answered but keeping it fails', async () => {
  await storeSiteDetails(db(), 'site-1', doc('site-1', 'Old'), SAVED_AT);
  for (const event of ['insert', 'update']) {
    db().run(sql.raw(`create trigger block_${event} before ${event} on site_details_cache begin select raise(abort, 'disk full'); end`));
  }
  rpc.mockResolvedValue(answer(doc('site-1', 'New')));

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(result.current).toMatchObject({ kind: 'fresh', details: { highlights: [{ text: 'New' }] } }));
});

it('keeps the saved copy, offline, when the fetch fails', async () => {
  await storeSiteDetails(db(), 'site-1', doc('site-1'), SAVED_AT);
  rpc.mockRejectedValue(new Error('no signal'));

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(result.current).toMatchObject({ kind: 'copy', offline: true, fetchedAt: SAVED_AT }));
});

it('is unavailable when the fetch fails and there is no copy', async () => {
  rpc.mockRejectedValue(new Error('no signal'));

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(result.current).toEqual({ kind: 'unavailable' }));
});

it('is loading while the fetch runs with no copy', async () => {
  rpc.mockReturnValue(new Promise(() => {}));

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(rpc).toHaveBeenCalled());
  expect(result.current).toEqual({ kind: 'loading' });
});

it('treats a build with no backend as a failed fetch', async () => {
  mockState.cloud = { configured: false };
  await storeSiteDetails(db(), 'site-1', doc('site-1'), SAVED_AT);

  const { result } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(result.current).toMatchObject({ kind: 'copy', offline: true }));
  expect(rpc).not.toHaveBeenCalled();
});

it('stays loading and fetches nothing without a site', async () => {
  const { result } = await renderHook(() => useSiteDetails(undefined));
  await Promise.resolve();
  expect(result.current).toEqual({ kind: 'loading' });
  expect(rpc).not.toHaveBeenCalled();
});

it('starts over when the site changes', async () => {
  rpc.mockImplementation(async (_name: string, args: { p_site_id: string }) => answer(doc(args.p_site_id)));

  const { result, rerender } = await renderHook(({ id }: { id: string }) => useSiteDetails(id), {
    initialProps: { id: 'site-1' },
  });
  await waitFor(() => expect(result.current.kind).toBe('fresh'));

  await rerender({ id: 'site-2' });
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  expect(rpc).toHaveBeenLastCalledWith('site_details', { p_site_id: 'site-2' });
  await waitFor(() => expect(result.current).toMatchObject({ kind: 'fresh', details: { siteId: 'site-2' } }));
});

it('sets no state after unmount', async () => {
  let resolve: (a: Answer) => void = () => {};
  rpc.mockReturnValue(new Promise<Answer>((r) => (resolve = r)));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

  const { unmount } = await renderHook(() => useSiteDetails('site-1'));
  await waitFor(() => expect(rpc).toHaveBeenCalled());
  await unmount();
  resolve(answer(doc('site-1')));
  await new Promise((r) => setTimeout(r, 0));

  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});
