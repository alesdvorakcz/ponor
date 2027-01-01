import { AuthApiError, AuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';

import { createDiveSite, listDiveSites } from '../db/catalogue';
import { createDive, listDives } from '../db/dives';
import { readTrusted, trustedQuery } from '../db/settings';
import {
  getGuestCatalogueWatermark,
  getLastPulledAt,
  getLogbookOwner,
  getPullPosition,
  recordLogbookOwner,
  recordPull,
} from '../db/syncState';
import { syncState } from '../db/schema';
import { createTestDb, type TestDb } from '../db/testDb';
import { fakeRequest, fakeSession, fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { forgetTurnedAway, tellTurnedAway } from '../platform/linkTab';
import { forgetNewPassword } from '../platform/newPasswordOwed';
import { authLinkState, setAuthLinkState } from './authLinkState';
import { createLocalLogbook } from './localLogbook';
import { countUnsyncedRows, PULL_PAGE_SIZE, PUSH_RPC } from './sync';
import {
  createSyncEngine,
  RETRY_CEILING_MS,
  RETRY_FIRST_MS,
  sayRefused,
  sayReplaced,
  SAVE_DEBOUNCE_MS,
  syncEngine,
  type SyncEngine,
} from './syncEngine';

jest.mock('../platform/linkTab', () => ({ ...jest.requireActual('../platform/linkTab'), tellTurnedAway: jest.fn(), forgetTurnedAway: jest.fn() }));
jest.mock('../platform/newPasswordOwed', () => ({ ...jest.requireActual('../platform/newPasswordOwed'), forgetNewPassword: jest.fn() }));

/** A download that starts at the beginning (#76). */
const FROM_NOTHING = { last_pulled_at: null, page_size: PULL_PAGE_SIZE, page_after: null };

/**
 * **DESIGN.md §7.5's engine: when a cycle runs, and the guarantee that only one does.**
 *
 * **No round trip has ever been performed from this repository** — see `cloud/sync.test.ts`
 * for what that means. The database below is real and in memory with the real migrations on
 * it; the server is `src/testing/fakeSyncServer.ts`.
 *
 * ── What is aimed at here, and why none of it would show in a diff ────────────────────────
 *
 * Every failure this file is about is silent, and three of them are silent in the direction
 * that looks like success:
 *
 * · **A trigger that fires while signed out** reaches for the network from a device §1 says
 *   is a complete offline logbook, and on a guest's phone it would do so after every save,
 *   for ever, with nothing on any screen different.
 * · **Two cycles overlapping** is not two syncs. Both push the same rows and both clear flags
 *   against clocks the other has had restamped, so a flag is cleared for a row the server took
 *   a different version of and a diver's edit stays on one phone. Nothing raises.
 * · **A debounce that never fires** is a logbook that never syncs. The textbook
 *   trailing-edge shape produces it exactly, on a diver who keeps working.
 * · **A retry that never stops** is a phone dialling a dead server every thirty seconds until
 *   its battery goes.
 */

let db: TestDb;
let server: FakeSyncServer;
let client: SupabaseClient;

beforeEach(() => {
  jest.useFakeTimers();
  db = createTestDb();
  server = new FakeSyncServer();
  client = fakeSupabaseClient(server) as unknown as SupabaseClient;
});

afterEach(() => {
  jest.useRealTimers();
});

/** An engine over the real database and whichever backend a test hands it. */
function engineOver(backend: SupabaseClient | null = client): SyncEngine {
  return createSyncEngine({ db, client: () => backend });
}

function engineOverDb(other: TestDb): SyncEngine {
  return createSyncEngine({ db: other, client: () => client });
}


/**
 * Lets every already-scheduled microtask run, without advancing a timer.
 *
 * `jest.useFakeTimers()` leaves promises alone — they are microtasks, not timers — so this is
 * a real `await` on an immediately-resolved promise, repeated enough times to drain a whole
 * cycle's chain of them. **Deliberately far more than a cycle needs.** A whole cycle is on the
 * order of forty awaits (the queue, `getSession`, four pending reads, the push, four flag
 * clears, four applies, the pull, the watermark), and the assertions this helper is riskiest
 * for are the *negative* ones — "nothing happened yet" — where too few iterations is a false
 * pass. The positive tests in this file use the identical helper, so a count too small to
 * drain a cycle would turn them red rather than leaving the negatives quietly vacuous.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 400; i += 1) await Promise.resolve();
}

/** Moves the fake clock and then drains what the timers started. */
async function advance(ms: number): Promise<void> {
  jest.advanceTimersByTime(ms);
  await settle();
}

/** The RPCs the server was actually asked for, in order — **without the standing question
 * (#54)**, which every signed-in cycle asks between its push and its pull and whose failure
 * costs the cycle nothing, so a test about the cycle's own calls reads them without it. */
function calls(): string[] {
  return server.calls.map((call) => call.rpc).filter((rpc) => rpc !== 'my_standing');
}

/** How many complete cycles reached the server. Each is one push (only when something is
 * pending) and one pull, so pulls are what a cycle can always be counted by. */
function cycles(): number {
  return calls().filter((rpc) => rpc === 'pull_changes').length;
}

describe('what a cycle is, decided when it runs (§7.5, #28)', () => {
  it('does nothing at all on a build with no backend — no call, no error, no throw', async () => {
    await createDive(db, { date: '2026-08-16' });

    expect(await engineOver(null).request()).toEqual({ kind: 'skipped' });

    expect(server.calls).toEqual([]);
  });

  /**
   * **The one that matters on the commonest device there is.** Every local write sets the
   * dirty flag whether or not anybody is signed in (`db/dirty.ts` — the flag is about the row),
   * so a guest's whole logbook is pending — and none of it may go anywhere: there is nobody to
   * push as. Since #28 a guest's cycle does one thing, and it is a download: the community
   * catalogue, through `pull_catalogue`, and nothing of any account.
   */
  it('downloads the catalogue when nobody is signed in, and sends nothing however much is waiting (#28)', async () => {
    await createDive(db, { date: '2026-08-16' });
    server.seed('dive_sites', { id: 'shark-point', name: 'Shark Point' });
    const guest = fakeSupabaseClient(server, { session: null }) as unknown as SupabaseClient;

    expect(await engineOver(guest).request()).toEqual({ kind: 'downloaded', pulled: 1 });

    expect(calls()).toEqual(['pull_catalogue']);
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['shark-point']);
  });

  /**
   * **A keychain that will not answer skips the cycle** — no push, no download, and no retry over
   * it. Not a guest's download (#28, review of PR #105): supabase-js reads the same keychain for
   * every RPC's token (`_getSessionToken` → `auth.getSession()`), so on a real phone the download
   * would fail too and climb the retry ladder against a keychain nothing here can unlock. The next
   * trigger — a return to the foreground — asks again.
   */
  it('skips the cycle when the session cannot be read: no push, no download, no retry (#28)', async () => {
    await createDive(db, { date: '2026-08-16' });
    const locked = fakeSupabaseClient(server, { session: 'unreadable' }) as unknown as SupabaseClient;
    const engine = engineOver(locked);

    expect(await engine.request()).toEqual({ kind: 'skipped' });

    await advance(RETRY_CEILING_MS * 4);
    expect(calls()).toEqual([]);
  });

  /**
   * Review Focus 2: a guest's first launch with no signal. The download fails like any cycle,
   * the retry ladder arms, and the retry downloads the whole catalogue — the failure moved no
   * watermark.
   */
  it('retries a guest download that failed, from nothing, until it lands (#28)', async () => {
    server.seed('dive_sites', { id: 'shark-point', name: 'Shark Point' });
    server.refusal = { message: 'offline', code: 'PGRST000' };
    const guest = fakeSupabaseClient(server, { session: null }) as unknown as SupabaseClient;
    const engine = engineOver(guest);

    expect(await engine.request()).toEqual({ kind: 'failed' });
    expect(await listDiveSites(db)).toEqual([]);

    await advance(RETRY_FIRST_MS);

    expect(server.calls.map((call) => [call.rpc, call.args])).toEqual([
      ['pull_catalogue', FROM_NOTHING],
      ['pull_catalogue', FROM_NOTHING],
    ]);
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['shark-point']);
  });

  /**
   * Spec §3.5: sign-out can happen with no signal — with nothing pending the push makes no call,
   * and the gate counts rows. The erase then takes the catalogue and both watermarks, the guest
   * download that follows fails, and the retry brings the catalogue back whole.
   */
  it('brings the catalogue back after a sign-out made with no signal (#28)', async () => {
    server.seed('dive_sites', { id: 'shark-point', name: 'Shark Point' });
    await engineOver(client).request();
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['shark-point']);
    server.refusal = { message: 'offline', code: 'PGRST000' };

    const logbook = createLocalLogbook({ db, client: () => client, exclusive: (work) => work() });
    if (!logbook.wired) throw new Error('the seam under test is not wired');
    expect(await logbook.wipe()).toEqual({ done: true });
    expect(await listDiveSites(db)).toEqual([]);
    expect(await getGuestCatalogueWatermark(db)).toBeNull();
    expect(await getLastPulledAt(db)).toBeNull();

    const guest = fakeSupabaseClient(server, { session: null }) as unknown as SupabaseClient;
    const engine = engineOver(guest);
    expect(await engine.request()).toEqual({ kind: 'failed' });
    await advance(RETRY_FIRST_MS);

    const downloads = server.calls.filter((call) => call.rpc === 'pull_catalogue');
    expect(downloads.map((call) => call.args)).toEqual([FROM_NOTHING, FROM_NOTHING]);
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['shark-point']);
  });

  /**
   * **The session is read afresh on every cycle, not once and remembered**, which is the whole
   * reason the guard lives in the engine rather than at the four trigger sites. A save window
   * is ten seconds long and signing out is one tap.
   *
   * The first cycle is what makes this falsifiable rather than decorative: an engine that read
   * the session once and cached it would answer this test's *second* question with the first
   * answer, and every trigger after a sign-out would go on syncing. Without a successful cycle
   * in front of it there is nothing for a cache to have cached, and the mutation survives —
   * which is exactly what happened the first time this was written.
   */
  it('re-reads the session on every cycle, so one after a sign-out only downloads the catalogue', async () => {
    let signedIn = true;
    const leaving = {
      rpc: (rpc: string, args: Record<string, unknown>) => fakeRequest(() => server.call(rpc, args)),
      auth: { getSession: async () => ({ data: { session: signedIn ? fakeSession(server) : null } }) },
    } as unknown as SupabaseClient;
    const engine = engineOver(leaving);

    // A whole cycle while signed in, so the engine has had a session in its hands.
    await createDive(db, { date: '2026-08-16' });
    expect((await engine.request()).kind).toBe('synced');
    const whileSignedIn = server.calls.length;
    expect(whileSignedIn).toBeGreaterThan(0);

    // Now the diver signs out with a save window already armed.
    await createDive(db, { date: '2026-08-17' });
    engine.requestAfterSave();
    signedIn = false;

    await advance(SAVE_DEBOUNCE_MS);

    // The armed window's cycle ran as a guest: a catalogue download, and the dive made while
    // signed in — still pending — did not go up (#28).
    const afterSignOut = server.calls.slice(whileSignedIn).map((call) => call.rpc);
    expect(afterSignOut).toEqual(['pull_catalogue']);
    expect((await engine.request()).kind).toBe('downloaded');
    expect(server.calls.slice(whileSignedIn).map((call) => call.rpc)).toEqual(['pull_catalogue', 'pull_catalogue']);
  });
});

describe('one cycle at a time (§7.5)', () => {
  /**
   * Four triggers arriving together are one sync. The engine is idle, so the first request
   * schedules a cycle that has not read anything yet — every other request in the same tick
   * therefore gets exactly what it wanted from that one.
   */
  it('coalesces a burst of triggers into a single cycle', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });

    const outcomes = await Promise.all([
      engine.request(),
      engine.request(),
      engine.request(),
      engine.request(),
    ]);

    expect(cycles()).toBe(1);
    expect(calls()).toEqual(['push_changes', 'pull_changes']);
    expect(outcomes.map((outcome) => outcome.kind)).toEqual(['synced', 'synced', 'synced', 'synced']);
  });

  /**
   * **A request made while a cycle is running gets one of its own, and it runs afterwards
   * rather than beside it.** Both halves are load-bearing: the running cycle has already read
   * its push set, so a dive saved a moment later would be dropped by a coalescing that went
   * this far — and two cycles at once is the flag-clearing corruption in this file's docblock.
   *
   * The lock is proved by holding the first cycle open: while it is held, the second has made
   * no call at all.
   */
  it('queues a request made mid-cycle behind it instead of running both', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let firstCall = true;
    const slow = {
      rpc: (rpc: string, args: Record<string, unknown>) => fakeRequest(async () => {
        if (firstCall) {
          firstCall = false;
          await held;
        }
        return server.call(rpc, args);
      }),
      auth: { getSession: async () => ({ data: { session: fakeSession(server) } }) },
    } as unknown as SupabaseClient;
    const engine = createSyncEngine({ db, client: () => slow });

    const first = engine.request();
    await settle();
    // The first cycle has started and is stuck inside its first RPC.
    expect(server.calls.length).toBe(0);

    const second = engine.request();
    await settle();
    expect(second).not.toBe(first);
    expect(server.calls.length).toBe(0);

    release();
    await first;
    await second;
    expect(cycles()).toBe(2);
  });

  /** `runExclusive` shares the same lock, which is what §7.4's wipe is built on
   * (`cloud/localLogbook.ts`): nothing syncs inside it. */
  it('runs nothing while exclusive work holds the engine', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });

    let release = () => {};
    const work = new Promise<void>((resolve) => {
      release = resolve;
    });
    const exclusive = engine.runExclusive(() => work);
    await settle();

    void engine.request();
    await settle();
    expect(server.calls).toEqual([]);

    release();
    await exclusive;
    await settle();
    expect(cycles()).toBe(1);
  });

  /** And it drops what was already scheduled, because the caller is about to change the same
   * rows and a window armed before it cannot know that (§7.4's erase). */
  it('drops an armed save window when exclusive work takes the engine', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });
    engine.requestAfterSave();

    await engine.runExclusive(async () => undefined);

    await advance(SAVE_DEBOUNCE_MS * 4);
    expect(server.calls).toEqual([]);
  });

  /** A cycle that fails must not strand the queue behind it. */
  it('keeps running after a failed cycle rather than wedging the queue', async () => {
    const engine = engineOver();
    // Something to push, so the refusal is the push's: the standing question (#54) would
    // otherwise spend it and the cycle go through.
    await createDive(db, { date: '2026-08-16' });
    server.refusal = { message: 'fetch failed' };

    expect(await engine.request()).toEqual({ kind: 'failed' });
    expect(await engine.request()).toEqual({ kind: 'synced', report: { pushed: 1, pulled: 0 } });
  });

  /**
   * **And nor must exclusive work that *rejects*, which is the case the queue's own release is
   * written for.** A cycle never rejects — it swallows its failure and reports `failed` (§1) —
   * so the only thing that can leave a rejected promise on the lock is `runExclusive`, and
   * §7.4's wipe rejects whenever the erase itself could not run (`cloud/localLogbook.ts`, and
   * `auth.ts` turns that into `wipeFailed`). Released on a *settled* job rather than a
   * successful one, or a diver whose sign-out failed once never syncs again for the life of
   * the process.
   */
  it('keeps running after exclusive work rejects', async () => {
    const engine = engineOver();

    await expect(
      engine.runExclusive(() => Promise.reject(new Error('the erase could not run'))),
    ).rejects.toThrow('the erase could not run');

    expect(await engine.request()).toEqual({ kind: 'synced', report: { pushed: 0, pulled: 0 } });
    expect(cycles()).toBe(1);
  });
});

describe('a push in parts gives way between two parts (#114)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ advanceTimers: true });
  });

  it('lets exclusive work in after the part in hand, and sends the rest afterwards', async () => {
    // Sites go up at most 50 a call, so 120 are three parts.
    for (let n = 0; n < 120; n += 1) await createDiveSite(db, { name: `Site ${n}` }, 'pending');
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = () => {};
    const firstAsked = new Promise<void>((resolve) => {
      asked = resolve;
    });
    let first = true;
    const backend = {
      rpc: (rpc: string, args: Record<string, unknown>) => fakeRequest(async () => {
        if (first && rpc !== 'my_standing') {
          first = false;
          asked();
          await held;
        }
        return server.call(rpc, args);
      }),
      auth: { getSession: async () => ({ data: { session: fakeSession(server) } }) },
    } as unknown as SupabaseClient;
    const onSynced = jest.fn();
    const engine = createSyncEngine({ db, client: () => backend, onSynced });
    const sync = engine.request();
    await firstAsked;

    let callsBeforeWork = -1;
    const work = engine.runExclusive(async () => {
      callsBeforeWork = calls().length;
    });
    release();
    await work;

    // The part in hand went up and was cleared; no other part, and no pull.
    expect(callsBeforeWork).toBe(1);
    expect(calls()).toEqual([PUSH_RPC]);
    expect(await sync).toEqual({ kind: 'stopped' });
    expect(await countUnsyncedRows(db)).toBe(70);
    // #181: the server has not been asked for everything yet.
    expect(onSynced).not.toHaveBeenCalled();

    expect((await engine.request()).kind).toBe('synced');
    expect(await countUnsyncedRows(db)).toBe(0);
  });
});

/**
 * **What must not wait for a long download (#76, review of PR #111).** A download is many requests, and
 * on a weak signal they can take minutes. Where the next page starts is stored, so it can stop between
 * two pages and lose nothing.
 */
describe('a download gives way between two pages (#76)', () => {
  const PAGES = 4;

  beforeEach(() => {
    // Writing a page down pauses between batches on a timer (`db/batches.ts`), so time has to pass.
    jest.useFakeTimers({ advanceTimers: true });
    const places = (PAGES - 1) * PULL_PAGE_SIZE + 1;
    for (let n = 0; n < places; n += 1) {
      server.seed('dive_sites', { id: `s-${n}`, name: `Site ${n}`, updated_at: '2026-09-01T00:00:00.000Z' });
    }
  });

  /** A server that keeps its first answer back until `release`, for a diver or a guest. */
  function holding(session: () => object | null) {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = () => {};
    const firstAsked = new Promise<void>((resolve) => {
      asked = resolve;
    });
    let first = true;
    const backend = {
      rpc: (rpc: string, args: Record<string, unknown>) => fakeRequest(async () => {
        if (first && rpc !== 'my_standing') {
          first = false;
          asked();
          await held;
        }
        return server.call(rpc, args);
      }),
      auth: { getSession: async () => ({ data: { session: session() } }) },
    } as unknown as SupabaseClient;
    return { backend, firstAsked, release: () => release() };
  }

  it('lets exclusive work in after the page in hand, and carries on afterwards', async () => {
    const { backend, firstAsked, release } = holding(() => (fakeSession(server)));
    const engine = engineOver(backend);
    const download = engine.request();
    await firstAsked;

    let callsBeforeWork = -1;
    const work = engine.runExclusive(async () => {
      callsBeforeWork = calls().length;
    });
    release();
    await work;

    expect(callsBeforeWork).toBe(1);
    expect(await download).toEqual({ kind: 'stopped' });
    expect(await getPullPosition(db)).not.toBeNull();
    // Nothing is armed: what comes after the erase must not be a pull (§7.4).
    await advance(RETRY_CEILING_MS);
    expect(calls()).toHaveLength(1);

    expect((await engine.request()).kind).toBe('synced');
    expect(await listDiveSites(db)).toHaveLength((PAGES - 1) * PULL_PAGE_SIZE + 1);
    expect(await getPullPosition(db)).toBeNull();
  });

  it('erases what a stopped download brought, and where it got to', async () => {
    const { backend, firstAsked, release } = holding(() => (fakeSession(server)));
    const engine = engineOver(backend);
    const logbook = createLocalLogbook({ db, client: () => backend, exclusive: engine.runExclusive });
    if (!logbook.wired) throw new Error('the seam under test is not wired');
    const download = engine.request();
    await firstAsked;

    const erased = logbook.erase();
    release();
    await erased;
    await download;

    expect(calls()).toHaveLength(1);
    expect(await listDiveSites(db)).toEqual([]);
    expect(await getPullPosition(db)).toBeNull();
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('stops before asking again, too', async () => {
    const engine: SyncEngine = createSyncEngine({ db, client: () => backend });
    let work: Promise<void> | null = null;
    const backend = {
      rpc: (rpc: string, args: Record<string, unknown>) => fakeRequest(async () => {
        const answer = server.call(rpc, args);
        // While the last page is on its way.
        if (calls().length === PAGES) work = engine.runExclusive(async () => undefined);
        return answer;
      }),
      auth: { getSession: async () => ({ data: { session: fakeSession(server) } }) },
    } as unknown as SupabaseClient;

    expect(await engine.request()).toEqual({ kind: 'stopped' });
    await work;
    expect(calls()).toHaveLength(PAGES);
    expect(await getLastPulledAt(db)).not.toBeNull();
  });

  it('ends a guest’s download when somebody signs in, and starts theirs', async () => {
    let session: object | null = null;
    const { backend, firstAsked, release } = holding(() => session);
    const engine = engineOver(backend);
    const guests = engine.request();
    await firstAsked;

    session = fakeSession(server);
    const theirs = engine.request();
    release();

    expect(await guests).toEqual({ kind: 'stopped' });
    expect((await theirs).kind).toBe('synced');
    expect(calls()[0]).toBe('pull_catalogue');
    expect(calls().slice(1).every((rpc) => rpc === 'pull_changes')).toBe(true);
  });

  it('does not stop a diver’s download for another request', async () => {
    const { backend, firstAsked, release } = holding(() => (fakeSession(server)));
    const engine = engineOver(backend);
    const download = engine.request();
    await firstAsked;

    const another = engine.request();
    release();

    expect((await download).kind).toBe('synced');
    expect(await listDiveSites(db)).toHaveLength((PAGES - 1) * PULL_PAGE_SIZE + 1);
    expect((await another).kind).toBe('synced');
  });
});

describe('§7.5’s save window', () => {
  it('runs no cycle until the window is up, and exactly one when it is', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });

    engine.requestAfterSave();
    await advance(SAVE_DEBOUNCE_MS - 1);
    expect(server.calls).toEqual([]);

    await advance(1);
    expect(cycles()).toBe(1);
  });

  /** Eight saves inside one window are one sync — §7.5's whole point. */
  it('collapses a burst of saves into one cycle', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });

    for (let i = 0; i < 8; i += 1) {
      engine.requestAfterSave();
      jest.advanceTimersByTime(1_000);
    }
    await settle();
    await advance(SAVE_DEBOUNCE_MS);

    expect(cycles()).toBe(1);
  });

  /**
   * **And a diver who keeps working still syncs**, which is what a resetting window cannot
   * promise. Saves arrive every 8 s for two minutes; a trailing-edge debounce would push the
   * timer forward each time and never fire at all.
   */
  it('is not restarted by a later save, so a diver saving steadily is never starved', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });

    for (let i = 0; i < 15; i += 1) {
      engine.requestAfterSave();
      await advance(8_000);
    }

    // 120 s of saving at 8 s intervals. A window opens on a save, fires 10 s later, and the
    // next save after that opens the next one — so a cycle roughly every 16 s, seven of them
    // here. **The number that matters is that it is not zero**, which is exactly what a
    // trailing-edge debounce would have produced: every save inside 10 s of the last would
    // have pushed the timer out again, for the whole two minutes.
    expect(cycles()).toBeGreaterThanOrEqual(6);
    expect(cycles()).toBeLessThanOrEqual(9);
  });

  it('opens a fresh window for a save made after the last one fired', async () => {
    const engine = engineOver();
    engine.requestAfterSave();
    await advance(SAVE_DEBOUNCE_MS);

    engine.requestAfterSave();
    await advance(SAVE_DEBOUNCE_MS);

    expect(cycles()).toBe(2);
  });
});

describe('§7.5’s "connectivity restored", as a retry ladder', () => {
  /**
   * A backend that is signed in and refuses everything, **counting how often it was asked**.
   *
   * `server.calls` cannot be used for these: a call the fake server never sees leaves no trace
   * there, and a retry ladder is exactly a sequence of calls that fail. Counted here so an
   * assertion about "one more attempt" is about an attempt and not about a side effect of one.
   */
  function deadBackend() {
    const attempts = { count: 0 };
    const client = {
      rpc: (rpc: string) => fakeRequest(async () => {
        if (rpc !== 'my_standing') attempts.count += 1;
        return { data: null, error: { message: 'fetch failed' } };
      }),
      auth: { getSession: async () => ({ data: { session: fakeSession(server) } }) },
    } as unknown as SupabaseClient;
    return { attempts, client };
  }

  /** Nothing observes the radio, so what is checked is the consequence: a failed cycle is
   * tried again without anybody asking. */
  it('tries again by itself after a cycle fails', async () => {
    const { attempts, client: dead } = deadBackend();
    const engine = createSyncEngine({ db, client: () => dead });

    expect(await engine.request()).toEqual({ kind: 'failed' });
    expect(attempts.count).toBe(1);

    await advance(RETRY_FIRST_MS - 1);
    expect(attempts.count).toBe(1);

    await advance(1);
    expect(attempts.count).toBe(2);
  });

  /** It backs off rather than hammering: the second wait is twice the first, so the delay that
   * was enough last time is not enough this time. */
  it('doubles the wait after each further failure', async () => {
    const { attempts, client: dead } = deadBackend();
    const engine = createSyncEngine({ db, client: () => dead });

    await engine.request();
    await advance(RETRY_FIRST_MS);
    expect(attempts.count).toBe(2);

    // The same wait again buys nothing, because the second rung is twice as long.
    await advance(RETRY_FIRST_MS);
    expect(attempts.count).toBe(2);

    await advance(RETRY_FIRST_MS);
    expect(attempts.count).toBe(3);
  });

  /**
   * The ladder has a ceiling, so a device against a server that will never answer settles into
   * one call every five minutes rather than doubling into a timer nobody will ever see fire.
   * Ten failures at 30 s doubling would put the eleventh wait over eight hours.
   */
  it('stops doubling at the ceiling', async () => {
    const { attempts, client: dead } = deadBackend();
    const engine = createSyncEngine({ db, client: () => dead });

    await engine.request();
    for (let i = 0; i < 10; i += 1) await advance(RETRY_CEILING_MS);

    const before = attempts.count;
    expect(before).toBeGreaterThan(5);
    await advance(RETRY_CEILING_MS);
    expect(attempts.count).toBe(before + 1);
  });

  /**
   * A cycle that works clears the ladder, so the next failure starts at the bottom of it again
   * rather than at whatever the last outage climbed to. Without the reset the second retry
   * would be sixty seconds out and this advance would find nothing.
   */
  it('resets the ladder once a cycle succeeds', async () => {
    const engine = engineOver();
    // Each failure needs something to push, so the refusal is the push's (see `calls`).
    await createDive(db, { date: '2026-08-16' });
    server.refusal = { message: 'fetch failed' };
    expect(await engine.request()).toEqual({ kind: 'failed' });

    await advance(RETRY_FIRST_MS);
    const afterRecovery = calls().length;
    expect(afterRecovery).toBe(3); // the refused push, then the retry's push and pull

    await createDive(db, { date: '2026-08-17' });
    server.refusal = { message: 'fetch failed' };
    expect(await engine.request()).toEqual({ kind: 'failed' });
    await advance(RETRY_FIRST_MS);
    expect(calls().length).toBe(afterRecovery + 3);
  });

  /**
   * **Only the ladder's own tries climb it** (#106). A cycle somebody else asked for (a press of *Try
   * again*, a return to the app, a save) may fail while a retry is waiting, and says nothing about how long
   * the wait should be. Until #106 it took the armed retry down and put a longer one in its place: four
   * presses in a row left Ponor trying again in five minutes, not in thirty seconds, and a diver who kept
   * pressing was waiting longer for it than one who did not.
   */
  it('keeps the retry that is waiting when a cycle somebody asked for fails too', async () => {
    const { attempts, client: dead } = deadBackend();
    const engine = createSyncEngine({ db, client: () => dead });

    await engine.request();
    await advance(RETRY_FIRST_MS / 2);
    for (let i = 0; i < 4; i += 1) expect(await engine.request()).toEqual({ kind: 'failed' });
    expect(attempts.count).toBe(5);

    // The first failure's retry, when it was due.
    await advance(RETRY_FIRST_MS / 2 - 1);
    expect(attempts.count).toBe(5);
    await advance(1);
    expect(attempts.count).toBe(6);
    // And it is the ladder's second rung that follows, not its sixth.
    await advance(RETRY_FIRST_MS * 2);
    expect(attempts.count).toBe(7);
  });

  it('drops the retry when the session ends (`stop`)', async () => {
    const engine = engineOver();
    await createDive(db, { date: '2026-08-16' });
    server.refusal = { message: 'fetch failed' };
    expect(await engine.request()).toEqual({ kind: 'failed' });
    const before = calls().length;

    engine.stop();
    await advance(RETRY_CEILING_MS * 4);

    expect(calls().length).toBe(before);
  });

  it('drops an armed save window too', async () => {
    const engine = engineOver();
    engine.requestAfterSave();
    engine.stop();

    await advance(SAVE_DEBOUNCE_MS * 4);
    expect(server.calls).toEqual([]);
  });
});

describe('what a cycle actually does, end to end', () => {
  /**
   * **The whole reason this task exists.** Nothing in the app pulled before M2h, so a device
   * that signed back in never asked for the rows that were safe on the server. One
   * `request()` is what asks.
   */
  it('brings down a logbook this device has never seen', async () => {
    server.seed('dives', {
      id: '01920000-0000-7000-8000-00000000d1ce',
      date: '2026-08-16',
      status: 'logged',
      max_depth_m: 18,
      tanks: [],
      gear: [],
    });

    expect(await engineOver().request()).toEqual({ kind: 'synced', report: { pushed: 0, pulled: 1 } });
    expect((await listDives(db)).map((dive) => dive.date)).toEqual(['2026-08-16']);
  });

  it('sends what this device owes and reports it', async () => {
    await createDive(db, { date: '2026-08-16' });

    expect(await engineOver().request()).toEqual({ kind: 'synced', report: { pushed: 1, pulled: 0 } });
    expect(server.rows('dives').length).toBe(1);
  });

  /** §1: a failure costs the cycle and nothing else — the rows keep their flags and the
   * logbook is exactly where it was. */
  it('leaves the logbook and its flags alone when the server refuses', async () => {
    await createDive(db, { date: '2026-08-16' });
    server.refusal = { message: 'fetch failed' };

    expect(await engineOver().request()).toEqual({ kind: 'failed' });
    expect((await listDives(db)).length).toBe(1);
    expect(server.rows('dives')).toEqual([]);
  });
});

describe('the engine the app actually ships', () => {
  /**
   * There is exactly one, for the reason `cloud` and `localLogbook` are each one: a second
   * engine is a second serialiser, which is no serialiser at all. This pins that the module
   * exports a singleton rather than a factory the app calls twice.
   */
  it('is a single module constant', () => {
    expect(syncEngine).toBe(syncEngine);
    expect(typeof syncEngine.request).toBe('function');
    expect(typeof syncEngine.requestAfterSave).toBe('function');
    expect(typeof syncEngine.runExclusive).toBe('function');
    expect(typeof syncEngine.stop).toBe('function');
  });

  /** Building it starts nothing — `supabase.ts`'s contract, one module further out. A timer
   * armed at module scope would be a cycle nobody asked for, on a build with no account. */
  it('has armed no timer merely by existing', () => {
    expect(jest.getTimerCount()).toBe(0);
  });

  /** The two constants §7.5 is written in terms of, pinned so a "tidy-up" that turned 10 s
   * into 10 ms or the ceiling into a millisecond has to say so here. */
  it('waits ten seconds after a save and no more than five minutes between retries', () => {
    expect(SAVE_DEBOUNCE_MS).toBe(10_000);
    expect(RETRY_FIRST_MS).toBe(30_000);
    expect(RETRY_CEILING_MS).toBe(300_000);
  });
});

describe('whose logbook a cycle runs for (#115)', () => {
  const JANA = { id: '11111111-1111-7111-8111-111111111111', email: 'jana@example.com' };
  const PETR = '22222222-2222-7222-8222-222222222222';

  async function janasLogbookSent() {
    server.uid = JANA.id;
    server.email = JANA.email;
    await recordLogbookOwner(db, JANA);
    await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    expect((await engineOver().request()).kind).toBe('synced');
    expect(await countUnsyncedRows(db)).toBe(0);
  }

  it('names the account on a phone that was signed in when the update arrived, and marks nothing', async () => {
    await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    expect((await engineOver().request()).kind).toBe('synced');
    // What a build before #115 leaves: the logbook and the watermark, and nobody named.
    await db.delete(syncState);
    await recordPull(db, server.now());
    expect(await getLogbookOwner(db)).toBeNull();

    expect((await engineOver().request()).kind).toBe('synced');
    expect(await getLogbookOwner(db)).toEqual({ id: server.uid, email: server.email });
    expect(calls().filter((rpc) => rpc === PUSH_RPC)).toHaveLength(1);
  });

  it('runs nothing for another account while the phone keeps unsent rows, ends that session, and says so', async () => {
    await janasLogbookSent();
    await createDive(db, { date: '2026-08-17', maxDepthM: 12 });
    server.uid = PETR;
    server.email = 'petr@example.com';
    const before = server.calls.length;
    // What the account screen is told (review of PR #128): a sign-in whose own claim never answered
    // would otherwise end in a sign-out nobody explains.
    const onRefused = jest.fn();

    expect(await createSyncEngine({ db, client: () => client, onRefused }).request()).toEqual({
      kind: 'refused',
      previous: JANA,
      pending: 1,
    });
    expect(onRefused).toHaveBeenCalledWith({ previous: JANA, pending: 1, email: 'petr@example.com', userId: PETR });
    expect(forgetTurnedAway).not.toHaveBeenCalledWith(PETR);
    expect(server.calls.slice(before)).toEqual([]);
    expect(server.signOuts).toBe(1);
    expect(await listDives(db)).toHaveLength(2);
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });

  // In a browser the sign-in may have been made by another tab, which a mail's link opened (#173). The
  // session's end reaches it by itself; why it ended has to be said.
  it('tells the account screen, and the browser’s other tabs, that it turned the account away', () => {
    (forgetNewPassword as jest.Mock).mockReturnValue(false);
    sayRefused({ previous: JANA, pending: 1, email: 'petr@example.com', userId: PETR });
    expect(authLinkState()).toEqual({ kind: 'refused', previous: JANA, pending: 1, email: 'petr@example.com', recovery: false });
    expect(tellTurnedAway).toHaveBeenCalledWith(PETR);
    // Its own new password, and not one another account was asked for.
    expect(forgetNewPassword).toHaveBeenCalledWith(PETR);
  });

  // `sayRefused` says nothing unless the app's own engine is the one that calls it.
  it('is what the app’s own engine does with a refusal', async () => {
    await janasLogbookSent();
    await createDive(db, { date: '2026-08-17', maxDepthM: 12 });
    server.uid = PETR;
    let app: { syncEngine: SyncEngine; state: () => unknown } | undefined;
    jest.isolateModules(() => {
      jest.doMock('../db/client', () => ({ db }));
      jest.doMock('./supabase', () => ({ cloud: { configured: true, client } }));
      app = {
        syncEngine: (jest.requireActual('./syncEngine') as typeof import('./syncEngine')).syncEngine,
        state: (jest.requireActual('./authLinkState') as typeof import('./authLinkState')).authLinkState,
      };
    });
    await app?.syncEngine.request();
    expect(app?.state()).toMatchObject({ kind: 'refused', previous: JANA, pending: 1 });
  });

  // The account screen says after the way out that the link is used up, and only for a reset's: its
  // diver has no password to sign in with.
  it('says it was a reset link’s sign-in, when a new password was still owed', () => {
    (forgetNewPassword as jest.Mock).mockReturnValue(true);
    sayRefused({ previous: JANA, pending: 1, email: 'petr@example.com', userId: PETR });
    expect(authLinkState()).toMatchObject({ kind: 'refused', recovery: true });
  });

  // The mail's tab signs in without the logbook (#173), so when the app opens there what the link did
  // is still being said, and it had no logbook to erase. This cycle is the first that has. Whoever was
  // named before, the newest erase is the news; and a failure or a refusal was about something else.
  const PETER = { id: PETR, email: 'petr@example.com' };
  it.each([
    [{ kind: 'idle' }, { kind: 'replaced', previous: JANA }],
    [{ kind: 'replaced', previous: PETER }, { kind: 'replaced', previous: JANA }],
    [{ kind: 'failed', message: 'That link doesn’t work.' }, { kind: 'replaced', previous: JANA }],
    [{ kind: 'refused', previous: PETER, pending: 1, email: null, recovery: false }, { kind: 'replaced', previous: JANA }],
    [{ kind: 'signedIn', adopted: 0, replaced: null }, { kind: 'signedIn', adopted: 0, replaced: JANA }],
    [{ kind: 'signedIn', adopted: 0, replaced: PETER }, { kind: 'signedIn', adopted: 0, replaced: JANA }],
    [{ kind: 'recovery', adopted: 0, replaced: null }, { kind: 'recovery', adopted: 0, replaced: JANA }],
    [{ kind: 'passwordChanged' }, { kind: 'passwordChanged', replaced: JANA }],
    [{ kind: 'passwordChanged', replaced: PETER }, { kind: 'passwordChanged', replaced: JANA }],
    // A link being used has its own claim to come.
    [{ kind: 'working' }, { kind: 'working' }],
  ] as const)('says whose logbook a cycle erased, after %j', (link, then) => {
    setAuthLinkState(link);
    sayReplaced(JANA);
    expect(authLinkState()).toEqual(then);
  });

  it('erases a logbook that is all in its own account, and downloads the new account’s', async () => {
    server.uid = PETR;
    const petrsPhone = createTestDb();
    await createDive(petrsPhone, { date: '2025-05-01', maxDepthM: 9 });
    await engineOverDb(petrsPhone).request();
    await janasLogbookSent();
    server.uid = PETR;

    const onReplaced = jest.fn();
    expect((await createSyncEngine({ db, client: () => client, onReplaced }).request()).kind).toBe('synced');
    expect(onReplaced).toHaveBeenCalledWith(JANA);
    // An earlier refusal of this account is over (#173).
    expect(forgetTurnedAway).toHaveBeenCalledWith(PETR);
    expect((await listDives(db)).map((dive) => dive.date)).toEqual(['2025-05-01']);
    expect((await getLogbookOwner(db))?.id).toBe(PETR);
  });
});

/**
 * **A sync is one account's from its first request to its last (#186).** #115 compares the account once,
 * before anything goes up. supabase-js reads the session again for every request, so a sign-in as
 * somebody else in the middle — in a browser another tab can make one (#173) — sent the rest of the
 * sync for that account.
 */
describe('a session that changes while a sync runs (#186)', () => {
  const JANA = { id: '11111111-1111-7111-8111-111111111111', email: 'jana@example.com' };
  const PETR = '22222222-2222-7222-8222-222222222222';
  const STAMP = '2026-09-01T00:00:00.000Z';

  beforeEach(() => {
    // Writing a page down pauses between batches on a timer (`db/batches.ts`), so time has to pass.
    jest.useFakeTimers({ advanceTimers: true });
    server.uid = JANA.id;
    server.email = JANA.email;
  });

  const petrSignsIn = () => {
    server.uid = PETR;
    server.email = 'petr@example.com';
  };

  /** The app's client, with something to do once the server has answered its n-th request for `rpc`. */
  function after(rpc: string, nth: number, then: () => void, inner = fakeSupabaseClient(server)) {
    const tokens: (string | null)[] = [];
    let answered = 0;
    const backend = {
      ...inner,
      rpc: (name: string, args: Record<string, unknown>) =>
        fakeRequest(async (authorization) => {
          tokens.push(authorization);
          const request = inner.rpc(name, args);
          const answer = await (authorization === null ? request : request.setHeader('Authorization', authorization));
          if (name === rpc && ++answered === nth) then();
          return answer;
        }),
    } as unknown as SupabaseClient;
    return { backend, tokens };
  }

  /** Sites go up at most 50 a call, so 120 are three parts. */
  async function threePartsWaiting() {
    for (let n = 0; n < 120; n += 1) await createDiveSite(db, { name: `Site ${n}` }, 'pending');
  }

  it('sends no other part of a push, and leaves what it had not sent marked as unsent', async () => {
    await threePartsWaiting();
    const { backend } = after(PUSH_RPC, 1, petrSignsIn);

    expect(await engineOver(backend).request()).toEqual({ kind: 'stopped' });

    expect(calls()).toEqual([PUSH_RPC]);
    expect(server.rows('dive_sites').filter((row) => row.created_by === PETR)).toEqual([]);
    expect(server.rows('dive_sites')).toHaveLength(50);
    expect(await countUnsyncedRows(db)).toBe(70);
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });

  it('sends the rest once its own account is back', async () => {
    await threePartsWaiting();
    const { backend } = after(PUSH_RPC, 1, petrSignsIn);
    const engine = engineOver(backend);
    await engine.request();
    server.uid = JANA.id;
    server.email = JANA.email;

    expect((await engine.request()).kind).toBe('synced');

    expect(server.rows('dive_sites')).toHaveLength(120);
    expect(server.rows('dive_sites').every((row) => row.created_by === JANA.id)).toBe(true);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('starts no download after a push, and takes nobody else’s standing', async () => {
    server.seed('dives', { id: 'petrs', user_id: PETR, date: '2025-05-01', updated_at: STAMP });
    server.trusted.add(PETR);
    await createDive(db, { date: '2026-08-16' });
    const { backend } = after(PUSH_RPC, 1, petrSignsIn);

    expect(await engineOver(backend).request()).toEqual({ kind: 'stopped' });

    expect(server.calls.map((call) => call.rpc)).toEqual([PUSH_RPC]);
    expect((await listDives(db)).map((dive) => dive.date)).toEqual(['2026-08-16']);
    expect(readTrusted(await trustedQuery(db))).toBe(false);
    expect(await getLastPulledAt(db)).toBeNull();
  });

  describe('in a download of more than one page', () => {
    beforeEach(() => {
      for (let n = 0; n < PULL_PAGE_SIZE + 1; n += 1) {
        server.seed('dive_sites', { id: `s-${n}`, name: `Site ${n}`, updated_at: STAMP });
      }
      // Newer than any watermark, so the question a long download asks at its end would bring it.
      server.seed('dives', { id: 'petrs', user_id: PETR, date: '2025-05-01', updated_at: '2027-01-01T00:00:00.000Z' });
    });

    it('asks for no other page, and keeps the place it got to', async () => {
      const { backend } = after('pull_changes', 1, petrSignsIn);

      expect(await engineOver(backend).request()).toEqual({ kind: 'stopped' });

      expect(calls()).toEqual(['pull_changes']);
      expect(await getPullPosition(db)).not.toBeNull();
      expect(await getLastPulledAt(db)).toBeNull();
    });

    it('does not ask what changed meanwhile for somebody else', async () => {
      const { backend } = after('pull_changes', 2, petrSignsIn);

      expect(await engineOver(backend).request()).toEqual({ kind: 'stopped' });

      expect(calls()).toEqual(['pull_changes', 'pull_changes']);
      expect(await listDives(db)).toEqual([]);
    });
  });

  it('stops when nobody is signed in any more, and what was not sent stays unsent', async () => {
    await threePartsWaiting();
    const inner = fakeSupabaseClient(server);
    const { backend } = after(PUSH_RPC, 1, () => void inner.auth.signOut(), inner);

    expect(await engineOver(backend).request()).toEqual({ kind: 'stopped' });

    expect(calls()).toEqual([PUSH_RPC]);
    expect(await countUnsyncedRows(db)).toBe(70);
  });

  /** What supabase-js answers when the token has run out: none, and why. No signal leaves the session
   * where it is; a refusal from the server removes it. */
  const noSignal = new AuthRetryableFetchError('fetch failed', 0);
  const refusal = new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found');

  /** The app's client, whose session cannot be read while `renewal.error` says why. */
  function renewing(renewal: { error: Error | null }) {
    const inner = fakeSupabaseClient(server);
    return {
      ...inner,
      auth: {
        ...inner.auth,
        getSession: async () =>
          renewal.error === null
            ? inner.auth.getSession()
            : ({ data: { session: null }, error: renewal.error } as never),
      },
    };
  }

  // supabase-js keeps a failed renewal's answer for a minute, so the first retry gets it again, signal
  // or no signal (review of PR #190). Taken for nobody, that retry was a guest's download, and the last.
  it('fails, and tries again until the session is renewed, when there was no signal to renew it', async () => {
    await threePartsWaiting();
    const renewal: { error: Error | null } = { error: null };
    const { backend } = after(PUSH_RPC, 1, () => {
      renewal.error = noSignal;
    }, renewing(renewal));

    expect(await engineOver(backend).request()).toEqual({ kind: 'failed' });
    expect(calls()).toEqual([PUSH_RPC]);

    await advance(RETRY_FIRST_MS);
    expect(calls()).toEqual([PUSH_RPC]);

    renewal.error = null;
    await advance(2 * RETRY_FIRST_MS);
    expect(calls()).toEqual([PUSH_RPC, PUSH_RPC, PUSH_RPC, 'pull_changes']);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('is over when the server refuses to renew the session, and the next cycle is a guest’s', async () => {
    await threePartsWaiting();
    const renewal: { error: Error | null } = { error: null };
    const { backend } = after(PUSH_RPC, 1, () => {
      renewal.error = refusal;
    }, renewing(renewal));
    const engine = engineOver(backend);

    expect(await engine.request()).toEqual({ kind: 'stopped' });
    expect(await countUnsyncedRows(db)).toBe(70);

    expect((await engine.request()).kind).toBe('downloaded');
  });

  /**
   * A phone that keeps Jana's logbook with nobody signed in downloads as a guest (#28). Petr signs in,
   * and the server answers the catalogue's reader with the places only he may see. The claim refuses him
   * (#115), so nothing would ever take them out of her logbook again (review of PR #190).
   */
  it.each([
    ['between two pages', 1, 'answered'],
    ['as a page is asked for', 2, 'asked'],
  ] as const)('writes nothing of somebody’s who signs in during a guest’s download, %s', async (_when, nth, moment) => {
    await recordLogbookOwner(db, JANA);
    await createDive(db, { date: '2026-08-16' });
    for (let n = 0; n < PULL_PAGE_SIZE; n += 1) {
      server.seed('dive_sites', { id: `s-${n}`, name: `Site ${n}`, updated_at: STAMP });
    }
    server.seed('dive_sites', { id: 'petrs-own', name: 'Petr’s own', status: 'private', created_by: PETR, updated_at: '2026-09-01T00:00:01.000Z' });
    let signedIn = false;
    let asked = 0;
    const backend = {
      rpc: (name: string, args: Record<string, unknown>) =>
        fakeRequest(async (authorization) => {
          const here = name === 'pull_catalogue' && ++asked === nth;
          const signIn = () => {
            petrSignsIn();
            signedIn = true;
          };
          if (here && moment === 'asked') signIn();
          const answer =
            authorization !== null
              ? server.callAs(authorization, name, args)
              : signedIn
                ? server.call(name, args)
                : server.callAsGuest(name, args);
          await answer;
          if (here && moment === 'answered') signIn();
          return answer;
        }),
      auth: {
        getSession: async () => ({ data: { session: signedIn ? fakeSession(server) : null }, error: null }),
        signOut: async () => {
          signedIn = false;
          return { error: null };
        },
      },
    } as unknown as SupabaseClient;
    const engine = engineOver(backend);

    expect(await engine.request()).toEqual({ kind: 'stopped' });
    expect((await engine.request()).kind).toBe('refused');
    // And with nobody signed in again the download carries on, as a guest's.
    expect((await engine.request()).kind).toBe('downloaded');

    const here = (await listDiveSites(db)).map((site) => site.id);
    expect(here).not.toContain('petrs-own');
    expect(here).toHaveLength(PULL_PAGE_SIZE);
  });

  it('goes on with a renewed token of the same account', async () => {
    await threePartsWaiting();
    const { backend, tokens } = after(PUSH_RPC, 1, () => {
      server.renewals += 1;
    });

    expect((await engineOver(backend).request()).kind).toBe('synced');

    expect(await countUnsyncedRows(db)).toBe(0);
    expect(tokens.slice(0, 3)).toEqual([
      `Bearer token-0-of-${JANA.id}`,
      `Bearer token-1-of-${JANA.id}`,
      `Bearer token-1-of-${JANA.id}`,
    ]);
  });
});

/** **What the Map says while the catalogue is on its way** (#158): the engine tells, it keeps nothing. */
describe('word of how a download is going', () => {
  const told = (backend: SupabaseClient | null) => {
    const onDownload = jest.fn();
    return { onDownload, engine: createSyncEngine({ db, client: () => backend, onDownload }) };
  };
  const guestOf = (session: null | 'unreadable' = null) => fakeSupabaseClient(server, { session }) as unknown as SupabaseClient;

  it('says a cycle that failed, and the one that then finished', async () => {
    server.refusal = { message: 'offline', code: 'PGRST000' };
    const { engine, onDownload } = told(guestOf());
    await engine.request();
    expect(onDownload.mock.calls).toEqual([[true]]);
    await advance(RETRY_FIRST_MS);
    expect(onDownload).toHaveBeenLastCalledWith(false);
  });

  it('says so as soon as a page has landed, before the cycle is over', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    for (let n = 0; n <= PULL_PAGE_SIZE; n += 1) server.seed('dive_sites', { id: `s-${n}`, name: `Site ${n}`, updated_at: '2026-09-01T00:00:00.000Z' });
    const seen: number[] = [];
    const engine = createSyncEngine({ db, client: () => guestOf(), onDownload: (failed) => seen.push(failed ? -1 : calls().length) });
    await engine.request();
    expect(seen[0]).toBe(1);
    expect(calls().length).toBeGreaterThan(1);
  });

  // Review of #158: between a push with nothing in it and the pull, nothing has gone through. Said there,
  // the map's notice went away and came back at every retry.
  it('says nothing has gone through while a signed-in diver’s retries fail', async () => {
    // Every call fails, not only the next one: `refusal` is spent on the standing question.
    let down = true;
    const { engine, onDownload } = told({
      rpc: (rpc: string, args: Record<string, unknown>) =>
        fakeRequest(async () => (down ? { data: null, error: { message: 'offline', code: 'PGRST000' } } : server.call(rpc, args))),
      auth: { getSession: async () => ({ data: { session: fakeSession(server) } }) },
    } as unknown as SupabaseClient);
    await engine.request();
    await advance(RETRY_FIRST_MS);
    expect(onDownload.mock.calls).toEqual([[true], [true]]);
    down = false;
    await advance(RETRY_FIRST_MS * 2);
    expect(onDownload).toHaveBeenLastCalledWith(false);
  });

  /** #181: whether the server has been asked for everything since the app opened. */
  it('says that an account’s cycle ended well, and not one that failed or was a guest’s', async () => {
    const onSynced = jest.fn();
    let down = true;
    const signedIn = {
      rpc: (rpc: string, args: Record<string, unknown>) =>
        fakeRequest(async () => (down ? { data: null, error: { message: 'offline', code: 'PGRST000' } } : server.call(rpc, args))),
      auth: { getSession: async () => ({ data: { session: fakeSession(server) } }) },
    } as unknown as SupabaseClient;
    await createSyncEngine({ db, client: () => guestOf(), onSynced }).request();
    const engine = createSyncEngine({ db, client: () => signedIn, onSynced });
    await engine.request();
    expect(onSynced).not.toHaveBeenCalled();
    down = false;
    expect((await engine.request()).kind).toBe('synced');
    expect(onSynced).toHaveBeenCalledTimes(1);
  });

  it('counts a keychain that will not answer as a download that did not happen', async () => {
    const { engine, onDownload } = told(guestOf('unreadable'));
    await engine.request();
    expect(onDownload.mock.calls).toEqual([[true]]);
  });

  it('says nothing on a build with no backend', async () => {
    const { engine, onDownload } = told(null);
    await engine.request();
    expect(onDownload).not.toHaveBeenCalled();
  });
});
