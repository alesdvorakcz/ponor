import { queuedReports, queueReport } from '../db/reportQueue';
import { createTestDb, type TestDb } from '../db/testDb';
import type { ProtocolClient } from '../testing/fakeSyncServer';
import { REPORT_RPC, sendQueuedReports } from './reports';

/**
 * **Sending the report queue (#57, spec §6.1).** The database is real; the client is a stub that answers
 * each call as the script says, because the report function's refusals (and the one an unpasted server
 * gives, `PGRST202`) are what this file is about.
 */

let db: TestDb;

const SITE = '33333333-3333-7333-8333-333333333333';
const CENTRE = '55555555-5555-7555-8555-555555555555';
const OTHER = '44444444-4444-7444-8444-444444444444';

beforeEach(() => {
  db = createTestDb();
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

type Answer = { error: unknown } | 'throw';

/** A client whose n-th call answers `answers[n]` (no error once the script runs out). */
function scripted(answers: readonly Answer[] = []) {
  const calls: { rpc: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: async (rpc: string, args: Record<string, unknown>) => {
      const answer = answers[calls.length];
      calls.push({ rpc, args });
      if (answer === 'throw') throw new Error('Network request failed');
      return { data: { id: args.p_id }, error: answer?.error ?? null };
    },
  } as unknown as ProtocolClient;
  return { client, calls };
}

describe('sendQueuedReports', () => {
  it("sends each queued report with the server's kind word, and empties the queue", async () => {
    const siteId = await queueReport(db, { kind: 'site', placeId: SITE, reason: 'spam', note: 'Ads' });
    await tick();
    const centreId = await queueReport(db, { kind: 'center', placeId: CENTRE, reason: 'other', note: null });
    const { client, calls } = scripted();

    await expect(sendQueuedReports(db, client)).resolves.toBe(2);

    expect(calls.map((call) => call.rpc)).toEqual([REPORT_RPC, REPORT_RPC]);
    expect(REPORT_RPC).toBe('report_place');
    expect(calls[0]?.args).toEqual({ p_id: siteId, p_kind: 'site', p_target_id: SITE, p_reason: 'spam', p_note: 'Ads' });
    expect(calls[1]?.args).toEqual({ p_id: centreId, p_kind: 'centre', p_target_id: CENTRE, p_reason: 'other', p_note: null });
    expect(await queuedReports(db)).toEqual([]);
  });

  it('sends a review’s report (#43) by the review’s id', async () => {
    const id = await queueReport(db, { kind: 'review', placeId: OTHER, reason: 'personal', note: null });
    const { client, calls } = scripted();
    await expect(sendQueuedReports(db, client)).resolves.toBe(1);
    expect(calls[0]?.args).toEqual({ p_id: id, p_kind: 'review', p_target_id: OTHER, p_reason: 'personal', p_note: null });
  });

  it('does nothing, and calls nothing, with an empty queue', async () => {
    const { client, calls } = scripted();
    await expect(sendQueuedReports(db, client)).resolves.toBe(0);
    expect(calls).toEqual([]);
  });

  it.each(['23503', '22023', '42703'])('drops a row on %s and goes on, without counting it', async (code) => {
    await queueReport(db, { kind: 'site', placeId: SITE, reason: 'spam', note: null });
    await tick();
    const good = await queueReport(db, { kind: 'site', placeId: OTHER, reason: 'other', note: 'x' });
    const { client, calls } = scripted([{ error: { code, message: 'gone' } }]);

    await expect(sendQueuedReports(db, client)).resolves.toBe(1);

    expect(calls).toHaveLength(2);
    expect(calls[1]?.args.p_id).toBe(good);
    expect(await queuedReports(db)).toEqual([]);
  });

  it.each([
    ['PGRST202 (an unpasted server)', { code: 'PGRST202', message: 'Could not find the function' }],
    ['28000 (no session)', { code: '28000', message: 'no user' }],
    ['no signal', { message: 'fetch failed' }],
  ])('keeps the queue and resolves on %s', async (_name, error) => {
    await queueReport(db, { kind: 'site', placeId: SITE, reason: 'spam', note: null });
    await tick();
    await queueReport(db, { kind: 'site', placeId: OTHER, reason: 'other', note: null });
    const { client, calls } = scripted([{ error }]);

    await expect(sendQueuedReports(db, client)).resolves.toBe(0);

    expect(calls).toHaveLength(1);
    expect(await queuedReports(db)).toHaveLength(2);
  });

  it('keeps the queue and resolves when the call throws', async () => {
    await queueReport(db, { kind: 'site', placeId: SITE, reason: 'spam', note: null });
    const { client } = scripted(['throw']);

    await expect(sendQueuedReports(db, client)).resolves.toBe(0);

    expect(await queuedReports(db)).toHaveLength(1);
  });

  it('counts what went before a failure', async () => {
    await queueReport(db, { kind: 'site', placeId: SITE, reason: 'spam', note: null });
    await tick();
    await queueReport(db, { kind: 'site', placeId: OTHER, reason: 'other', note: null });
    const { client } = scripted([{ error: null }, { error: { code: 'PGRST202', message: 'x' } }]);

    await expect(sendQueuedReports(db, client)).resolves.toBe(1);

    expect(await queuedReports(db)).toHaveLength(1);
  });
});
