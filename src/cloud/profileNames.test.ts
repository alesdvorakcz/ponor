import {
  clearNamePending,
  forgetProfileNames,
  keepServerNames,
  keepUsername,
  profileNamesQuery,
  readProfileNames,
  saveNameHere,
} from '../db/settings';
import { createTestDb, type TestDb } from '../db/testDb';
import type { ProtocolClient } from '../testing/fakeSyncServer';
import { recordLogbookOwner } from '../db/syncState';
import { keepTakenUsername, NAME_RPC, saveUsername, sendQueuedName, USERNAME_RPC } from './profileNames';

/**
 * **A username and a name on the phone (#147).** The database is real; the client is a stub that answers
 * each call as the script says, because what the server answers is what this file is about.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

const names = async () => readProfileNames(await profileNamesQuery(db));

type Answer = { data?: unknown; error?: unknown } | 'throw' | (() => Promise<void>);

/** A client whose n-th call answers `answers[n]` (`{ result: 'ok' }` once the script runs out). */
function scripted(answers: readonly Answer[] = []) {
  const calls: { rpc: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: async (rpc: string, args: Record<string, unknown>) => {
      const answer = answers[calls.length];
      calls.push({ rpc, args });
      if (answer === 'throw') throw new Error('Network request failed');
      if (typeof answer === 'function') {
        await answer();
        return { data: { result: 'ok', name: args.p_name }, error: null };
      }
      return { data: answer?.data ?? { result: 'ok', name: args.p_name }, error: answer?.error ?? null };
    },
  } as unknown as ProtocolClient;
  return { client, calls };
}

describe('what the phone keeps', () => {
  it('knows nothing before the first answer', async () => {
    expect(await names()).toEqual({ username: null, name: null, namePending: false });
  });

  it('keeps what the server says, and an absent key keeps what it has', async () => {
    await keepServerNames(db, { username: 'jana.d', name: 'Jana' });
    expect(await names()).toEqual({ username: 'jana.d', name: 'Jana', namePending: false });

    await keepServerNames(db, {});
    expect(await names()).toEqual({ username: 'jana.d', name: 'Jana', namePending: false });

    await keepServerNames(db, { name: null });
    expect(await names()).toEqual({ username: 'jana.d', name: null, namePending: false });
  });

  it("keeps a name saved here over the server's until it has gone", async () => {
    await saveNameHere(db, 'Jana Nováková');
    await keepServerNames(db, { username: 'jana.d', name: 'Jana' });
    expect(await names()).toEqual({ username: 'jana.d', name: 'Jana Nováková', namePending: true });
  });

  it('clears the pending mark only while the name is still the one sent', async () => {
    await saveNameHere(db, 'Jana');
    await saveNameHere(db, 'Jana N.');
    await clearNamePending(db, 'Jana');
    expect((await names()).namePending).toBe(true);
    await clearNamePending(db, 'Jana N.');
    expect((await names()).namePending).toBe(false);
  });

  it('keeps a cleared name as cleared', async () => {
    await saveNameHere(db, 'Jana');
    await saveNameHere(db, null);
    expect(await names()).toEqual({ username: null, name: null, namePending: true });
    await clearNamePending(db, null);
    expect(await names()).toEqual({ username: null, name: null, namePending: false });
  });

  it('keeps a username the server took', async () => {
    await keepUsername(db, 'jana.pod.vodou');
    expect((await names()).username).toBe('jana.pod.vodou');
  });

  it('forgets both with a sign-out', async () => {
    await keepServerNames(db, { username: 'jana.d' });
    await saveNameHere(db, 'Jana');
    await forgetProfileNames(db);
    expect(await names()).toEqual({ username: null, name: null, namePending: false });
  });
});

describe('keepTakenUsername', () => {
  it('keeps it while the phone holds that account’s logbook', async () => {
    await recordLogbookOwner(db, { id: 'jana', email: null });
    await keepTakenUsername(db, 'jana', 'jana.d');
    expect((await names()).username).toBe('jana.d');
  });

  /** Found in the PR's review: an answer after a sign-out wrote the old account's username back. */
  it('keeps nothing once the phone is nobody’s, or another account’s', async () => {
    await keepTakenUsername(db, 'jana', 'jana.d');
    await recordLogbookOwner(db, { id: 'petr', email: null });
    await keepTakenUsername(db, 'jana', 'jana.d');
    expect((await names()).username).toBeNull();
  });
});

describe('sendQueuedName', () => {
  it('sends nothing when nothing waits', async () => {
    const { client, calls } = scripted();
    await sendQueuedName(db, client);
    expect(calls).toEqual([]);
  });

  it('sends the name saved here and stops waiting', async () => {
    await saveNameHere(db, 'Jana Nováková');
    const { client, calls } = scripted();
    await sendQueuedName(db, client);
    expect(calls).toEqual([{ rpc: NAME_RPC, args: { p_name: 'Jana Nováková' } }]);
    expect(await names()).toEqual({ username: null, name: 'Jana Nováková', namePending: false });
  });

  it('sends a cleared name as an empty one', async () => {
    await saveNameHere(db, null);
    const { client, calls } = scripted();
    await sendQueuedName(db, client);
    expect(calls).toEqual([{ rpc: NAME_RPC, args: { p_name: '' } }]);
    expect((await names()).namePending).toBe(false);
  });

  it.each(['invalid', 'suspended'])('stops waiting when the server answers %s, and the next standing says the name', async (result) => {
    await saveNameHere(db, 'Jana');
    await sendQueuedName(db, scripted([{ data: { result } }]).client);
    expect((await names()).namePending).toBe(false);
  });

  it('keeps waiting when the call fails, or the server has no such function yet, and never throws', async () => {
    await saveNameHere(db, 'Jana');
    await expect(sendQueuedName(db, scripted(['throw']).client)).resolves.toBeUndefined();
    await expect(sendQueuedName(db, scripted([{ error: { code: 'PGRST202' } }]).client)).resolves.toBeUndefined();
    await expect(sendQueuedName(db, scripted([{ data: { result: 'later' } }]).client)).resolves.toBeUndefined();
    expect((await names()).namePending).toBe(true);
  });

  /** Review Focus 2. */
  it('a name typed during the send stays pending', async () => {
    await saveNameHere(db, 'Jana');
    const { client } = scripted([() => saveNameHere(db, 'Jana N.').then(() => undefined)]);
    await sendQueuedName(db, client);
    expect(await names()).toEqual({ username: null, name: 'Jana N.', namePending: true });
  });
});

describe('saveUsername', () => {
  it('sends the username and says what the server answered', async () => {
    const { client, calls } = scripted([{ data: { result: 'ok', username: 'jana.d' } }]);
    await expect(saveUsername(client, 'jana.d')).resolves.toEqual({ kind: 'ok', username: 'jana.d' });
    expect(calls).toEqual([{ rpc: USERNAME_RPC, args: { p_username: 'jana.d' } }]);
  });

  it.each(['taken', 'short', 'invalid', 'dots', 'suspended'] as const)('passes %s on', async (result) => {
    await expect(saveUsername(scripted([{ data: { result } }]).client, 'x')).resolves.toEqual({ kind: result });
  });

  it('is unreachable when the call fails, the function is missing, or the answer makes no sense', async () => {
    await expect(saveUsername(scripted(['throw']).client, 'jana.d')).resolves.toEqual({ kind: 'unreachable' });
    await expect(saveUsername(scripted([{ error: { code: 'PGRST202' } }]).client, 'jana.d')).resolves.toEqual({ kind: 'unreachable' });
    await expect(saveUsername(scripted([{ data: { result: 'ok' } }]).client, 'jana.d')).resolves.toEqual({ kind: 'unreachable' });
    await expect(saveUsername(scripted([{ data: null }]).client, 'jana.d')).resolves.toEqual({ kind: 'unreachable' });
  });
});
