import type { SupabaseClient } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';

import { createDive, listDives } from '../db/dives';
import { getPullPosition, recordLogbookOwner, recordPull, recordPullPosition } from '../db/syncState';
import { createTestDb, type TestDb } from '../db/testDb';
import { fakeRequest, fakeSession, fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { exportReport, sayExport } from '../db/exportNotice';
import { PULL_PAGE_SIZE, PUSH_RPC } from './sync';
import { createSyncEngine, type SyncEngine } from './syncEngine';
import { readWholeLogbook } from './wholeLogbook';

/**
 * **An export is never part of a download without saying so** (#141, found in the review of PR #213): one asked for while
 * an account's first download was under way carried the dives that had landed by then, 500 of 1,200, and
 * nothing said so. A real database and a real engine, over `testing/fakeSyncServer.ts`.
 */
let db: TestDb;
let server: FakeSyncServer;

const DIVES = 2 * PULL_PAGE_SIZE + 1;
const STAMP = '2026-09-01T00:00:00.000Z';

beforeEach(() => {
  // Writing a page down pauses between batches on a timer (`db/batches.ts`), so time has to pass.
  jest.useFakeTimers({ advanceTimers: true });
  db = createTestDb();
  server = new FakeSyncServer();
  for (let n = 0; n < DIVES; n += 1) server.seed('dives', { id: `d-${n}`, date: '2026-08-16', updated_at: STAMP });
});

afterEach(() => jest.useRealTimers());

/** The fake server, which stops at the account's `nth` page: `reached` once it is asked for, and the
 * page then waits for `goOn`, or fails for good after `loseSignal`. */
function stoppingAt(nth: number) {
  let pages = 0;
  let goOn = () => {};
  let loseSignal = () => {};
  let arrived = () => {};
  const reached = new Promise<void>((resolve) => (arrived = resolve));
  const gate = new Promise<void>((resolve, reject) => {
    goOn = resolve;
    loseSignal = () => reject(new Error('no signal'));
  });
  gate.catch(() => {});
  const backend = {
    rpc: (rpc: string, args: Record<string, unknown>) =>
      fakeRequest(async () => {
        if (rpc === 'pull_changes' && (pages += 1) >= nth) {
          arrived();
          await gate;
        }
        return server.call(rpc, args);
      }),
    auth: { getSession: async () => ({ data: { session: fakeSession(server) }, error: null }) },
  } as unknown as SupabaseClient;
  return { engine: createSyncEngine({ db, client: () => backend }), reached, goOn: () => goOn(), loseSignal: () => loseSignal() };
}

const engineThatMustNotRun: Pick<SyncEngine, 'request'> = {
  request: () => {
    throw new Error('the export asked for a sync it did not need');
  },
};

it('waits for the account’s first download, and carries all of it', async () => {
  const { engine, reached, goOn } = stoppingAt(2);
  void engine.request();
  await reached;
  expect((await listDives(db)).length).toBe(PULL_PAGE_SIZE);

  const reading = readWholeLogbook(db, engine, true);
  goOn();

  expect((await reading).dives).toHaveLength(DIVES);
});

/** What *Account & data* says while the ring turns (#216): true only while the network is what it waits for. */
it('says when it starts to wait for the download, and when it no longer does', async () => {
  const { engine, reached, goOn } = stoppingAt(2);
  void engine.request();
  await reached;
  const said: boolean[] = [];

  const reading = readWholeLogbook(db, engine, true, (waiting) => said.push(waiting));
  await Promise.resolve();
  goOn();
  await reading;

  expect(said).toEqual([true, false]);
});

it('says it no longer waits when the sync throws, too', async () => {
  const said: boolean[] = [];
  const broken = { request: () => Promise.reject(new Error('never happens')) };
  await expect(readWholeLogbook(db, broken, true, (waiting) => said.push(waiting))).rejects.toThrow('never happens');
  expect(said).toEqual([true, false]);
});

it.each([
  ['a logbook that is here', true, () => recordPull(db, STAMP)],
  ['a guest’s', false, async () => {}],
])('says nothing of waiting over %s', async (_whose, signedIn, before) => {
  await before();
  const said: boolean[] = [];
  await readWholeLogbook(db, engineThatMustNotRun, signedIn, (waiting) => said.push(waiting));
  expect(said).toEqual([]);
});

it('brings the rest down itself when the download had stopped part way', async () => {
  const { engine, loseSignal } = stoppingAt(2);
  loseSignal();
  expect((await engine.request()).kind).toBe('failed');
  engine.stop();
  expect(await getPullPosition(db)).not.toBeNull();

  const back = createSyncEngine({ db, client: () => fakeSupabaseClient(server) as unknown as SupabaseClient });
  expect((await readWholeLogbook(db, back, true)).dives).toHaveLength(DIVES);
});

it('takes back that only part is here once a later sync has brought the rest', async () => {
  const { engine, loseSignal } = stoppingAt(2);
  loseSignal();
  await engine.request();
  engine.stop();
  sayExport({ kind: 'part', file: 'csv', dives: PULL_PAGE_SIZE });

  const back = createSyncEngine({ db, client: () => fakeSupabaseClient(server) as unknown as SupabaseClient });
  expect((await back.request()).kind).toBe('synced');
  expect(exportReport()).toBeNull();
});

it('gives nothing rather than part of it when the rest cannot come down', async () => {
  const { engine, loseSignal } = stoppingAt(2);
  loseSignal();
  await expect(readWholeLogbook(db, engine, true)).rejects.toThrow('only part');
  engine.stop();
});

/**
 * The way out of a sync that never gets through (review 3 of PR #213): the push goes before the pull, so
 * one row the server always refuses means no download ever starts, and these dives are nowhere else.
 */
it('gives a diver the dives made here while the server refuses every push', async () => {
  await createDive(db, { date: '2026-08-17' });
  const backend = {
    rpc: (rpc: string, args: Record<string, unknown>) =>
      fakeRequest(async () =>
        rpc === PUSH_RPC ? { data: null, error: { message: 'violates a check', code: '23514' } } : server.call(rpc, args),
      ),
    auth: { getSession: async () => ({ data: { session: fakeSession(server) }, error: null }) },
  } as unknown as SupabaseClient;
  const engine = createSyncEngine({ db, client: () => backend });

  expect((await readWholeLogbook(db, engine, true)).dives).toHaveLength(1);
  engine.stop();
});

it('gives nothing when the download died while its first page was being written', async () => {
  // All of it in one page, the dives written before the card that fails.
  server = new FakeSyncServer();
  server.seed('dives', { id: 'd-1', date: '2026-08-16', updated_at: STAMP });
  server.seed('certifications', { id: 'c-1', agency: 'SSI', course: 'Open Water', updated_at: STAMP });
  db.run(sql`create trigger full before insert on certifications begin select raise(abort, 'disk full'); end`);
  const engine = createSyncEngine({ db, client: () => fakeSupabaseClient(server) as unknown as SupabaseClient });

  await expect(readWholeLogbook(db, engine, true)).rejects.toThrow('only part');
  expect(await listDives(db)).toHaveLength(1);
  expect(await getPullPosition(db)).toBeNull();
  engine.stop();
});

/** The server no longer knows where the download got to, so it goes back to the start (#76), and the
 * signal goes before the first page comes again. What landed the first time is still here. */
it('gives nothing when the download was sent back to the start and stopped there', async () => {
  const { engine, loseSignal } = stoppingAt(2);
  loseSignal();
  expect((await engine.request()).kind).toBe('failed');
  engine.stop();
  const backend = {
    rpc: (rpc: string, args: Record<string, unknown>) =>
      fakeRequest(async () => {
        if (rpc !== 'pull_changes') return server.call(rpc, args);
        if (args.page_after === null) throw new Error('no signal');
        return { data: null, error: { message: 'not a position', code: '22023' } };
      }),
    auth: { getSession: async () => ({ data: { session: fakeSession(server) }, error: null }) },
  } as unknown as SupabaseClient;
  const back = createSyncEngine({ db, client: () => backend });

  await expect(readWholeLogbook(db, back, true)).rejects.toThrow('only part');
  expect(await getPullPosition(db)).toBeNull();
  expect(await listDives(db)).toHaveLength(PULL_PAGE_SIZE);
  back.stop();
});

/** A page this build cannot read is refused whole, before any of it is written. */
it('gives a diver the dives made here when nothing of the first page could be read', async () => {
  await createDive(db, { date: '2026-08-17' });
  const backend = {
    rpc: (rpc: string, args: Record<string, unknown>) =>
      fakeRequest(async () => {
        const answer = await server.call(rpc, args);
        if (rpc !== 'pull_changes') return answer;
        const { changes, ...rest } = answer.data as { changes: { dives: Record<string, unknown>[] } };
        const dives = changes.dives.map(({ notes: _notes, ...row }) => row);
        return { data: { ...rest, changes: { ...changes, dives } }, error: null };
      }),
    auth: { getSession: async () => ({ data: { session: fakeSession(server) }, error: null }) },
  } as unknown as SupabaseClient;
  const engine = createSyncEngine({ db, client: () => backend });

  expect((await readWholeLogbook(db, engine, true)).dives).toHaveLength(1);
  engine.stop();
});

/** A session that lapsed leaves the logbook here and nobody signed in (#115), and a guest's sync
 * brings the catalogue, never the rest of it. */
it('refuses part of an account’s logbook at once with nobody signed in', async () => {
  await recordLogbookOwner(db, { id: server.uid, email: null });
  await recordPullPosition(db, 'page-2');
  await expect(readWholeLogbook(db, engineThatMustNotRun, false)).rejects.toThrow('only part');
});

it.each([true, false])('asks nothing of the network once the logbook has been whole (signed in: %s)', async (signedIn) => {
  await recordLogbookOwner(db, { id: server.uid, email: null });
  await recordPull(db, STAMP);
  await createDive(db, { date: '2026-08-17' });
  expect((await readWholeLogbook(db, engineThatMustNotRun, signedIn)).dives).toHaveLength(1);
});

it('asks nothing of the network for a guest', async () => {
  await createDive(db, { date: '2026-08-17' });
  expect((await readWholeLogbook(db, engineThatMustNotRun, false)).dives).toHaveLength(1);
});
