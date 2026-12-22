import { clearNamePending, keepUsername, profileNamesQuery, readProfileNames } from '../db/settings';
import { getLogbookOwner } from '../db/syncState';
import type { Db } from '../db/types';
import type { UsernameProblem } from '../domain/username';
import type { AccountClient } from './accountClient';

/**
 * **A username and a name, to and from the server (#147, DESIGN.md §7).** The phone does not sync the
 * `profiles` row: `my_standing` hands both over on every sync (`cloud/sync.ts`), the name goes up through
 * `set_name` from the sync cycle, like a report, and a username through `set_username` from its page,
 * online, because only the server knows whether one is taken.
 */

export const USERNAME_RPC = 'set_username';
export const NAME_RPC = 'set_name';

type RpcClient = Pick<AccountClient, 'rpc'>;

/** What the server answered a username, or `unreachable` when it could not say. */
export type UsernameAnswer =
  | { readonly kind: 'ok'; readonly username: string }
  | { readonly kind: UsernameProblem | 'taken' | 'suspended' | 'unreachable' };

const REFUSALS = new Set(['taken', 'short', 'invalid', 'dots', 'suspended']);

function resultOf(data: unknown): { result?: unknown; username?: unknown } {
  return typeof data === 'object' && data !== null ? (data as { result?: unknown; username?: unknown }) : {};
}

/** Asks the server to take `username`. Never throws: a failure is `unreachable`. */
export async function saveUsername(client: RpcClient, username: string): Promise<UsernameAnswer> {
  try {
    const { data, error } = await client.rpc(USERNAME_RPC, { p_username: username });
    if (error !== null && error !== undefined) return { kind: 'unreachable' };
    const answer = resultOf(data);
    if (answer.result === 'ok' && typeof answer.username === 'string') return { kind: 'ok', username: answer.username };
    if (typeof answer.result === 'string' && REFUSALS.has(answer.result)) {
      return { kind: answer.result as Exclude<UsernameAnswer['kind'], 'ok' | 'unreachable'> };
    }
    return { kind: 'unreachable' };
  } catch {
    return { kind: 'unreachable' };
  }
}

/**
 * Keeps a username the server took for `accountId`, **only while this phone holds that account's
 * logbook**: the answer can land after a sign-out has erased it, and would leave the old account's
 * username on a phone that is nobody's. Left out, the next standing brings it.
 */
export async function keepTakenUsername(db: Db, accountId: string, username: string): Promise<void> {
  if ((await getLogbookOwner(db))?.id === accountId) await keepUsername(db, username);
}

/**
 * Sends a name given here, if one waits. **Never throws**: a name is not part of the logbook, so nothing
 * about it may fail a cycle. `ok` stops the wait; so do `invalid` and `suspended`, which no later try
 * would change, and the next standing then says what the account holds. Anything else waits for the next
 * sync. The wait stops only while the name here is still the one sent (`clearNamePending`).
 */
export async function sendQueuedName(db: Db, client: RpcClient): Promise<void> {
  try {
    const here = readProfileNames(await profileNamesQuery(db));
    if (!here.namePending) return;
    const { data, error } = await client.rpc(NAME_RPC, { p_name: here.name ?? '' });
    if (error !== null && error !== undefined) return;
    const result = resultOf(data).result;
    if (result === 'ok' || result === 'invalid' || result === 'suspended') await clearNamePending(db, here.name);
  } catch {
    // What is left waits for the next cycle.
  }
}
