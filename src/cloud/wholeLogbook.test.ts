import type { SupabaseClient } from '@supabase/supabase-js';

import { createDive, listDives } from '../db/dives';
import { getPullPosition, recordLogbookOwner, recordPull } from '../db/syncState';
import { createTestDb, type TestDb } from '../db/testDb';
import { fakeRequest, fakeSession, fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { PULL_PAGE_SIZE } from './sync';
import { createSyncEngine, type SyncEngine } from './syncEngine';
import { readWholeLogbook } from './wholeLogbook';

/**
 * **An export is never part of a logbook** (#141, found in the review of PR #213): one asked for while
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

it('brings the rest down itself when the download had stopped part way', async () => {
  const { engine, loseSignal } = stoppingAt(2);
  loseSignal();
  expect((await engine.request()).kind).toBe('failed');
  engine.stop();
  expect(await getPullPosition(db)).not.toBeNull();

  const back = createSyncEngine({ db, client: () => fakeSupabaseClient(server) as unknown as SupabaseClient });
  expect((await readWholeLogbook(db, back, true)).dives).toHaveLength(DIVES);
});

it('gives nothing rather than part of it when the rest cannot come down', async () => {
  const { engine, loseSignal } = stoppingAt(2);
  loseSignal();
  await expect(readWholeLogbook(db, engine, true)).rejects.toThrow('has not all come down');
  engine.stop();
});

/** Signed in a moment ago: the device does not say yet whose logbook it keeps (`cloud/claim.ts`). */
it('gives nothing to a diver just signed in whose sync never got as far as naming the account', async () => {
  await createDive(db, { date: '2026-08-17' });
  const failing: Pick<SyncEngine, 'request'> = { request: async () => ({ kind: 'failed' }) };
  await expect(readWholeLogbook(db, failing, true)).rejects.toThrow('has not all come down');
});

/** A session that lapsed or cannot be read leaves the logbook here and nobody signed in (#115). */
it('gives nothing of an account’s part-downloaded logbook with nobody signed in', async () => {
  await recordLogbookOwner(db, { id: server.uid, email: null });
  const asGuest: Pick<SyncEngine, 'request'> = { request: async () => ({ kind: 'downloaded', pulled: 0 }) };
  await expect(readWholeLogbook(db, asGuest, false)).rejects.toThrow('has not all come down');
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
