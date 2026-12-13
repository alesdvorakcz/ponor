import type { SupabaseClient } from '@supabase/supabase-js';

import { askedByOldReset, keepVerifier } from './linkVerifier';
import { sessionStore } from './sessionStore';

const mockKept = new Map<string, string>();
jest.mock('./sessionStore', () => ({
  sessionStore: {
    getItem: jest.fn(async (key: string) => mockKept.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => void mockKept.set(key, value)),
    removeItem: jest.fn(async (key: string) => void mockKept.delete(key)),
  },
}));
beforeEach(() => mockKept.clear());

const KEY = 'sb-test-auth-token-code-verifier';
const CLIENT = { auth: { storageKey: 'sb-test-auth-token' } } as unknown as SupabaseClient;

// auth-js writes a new verifier over the old one before it asks for a mail, and deletes whatever is
// there after any failed request, one the server never heard of included (2.119.2).
describe('the verifier a mail’s link is checked against', () => {
  it('is put back after auth-js has thrown it away, or written over it', async () => {
    mockKept.set(KEY, '"first"');
    const putBack = await keepVerifier(CLIENT);
    mockKept.delete(KEY);
    await putBack();
    expect(mockKept.get(KEY)).toBe('"first"');
    mockKept.set(KEY, '"second"');
    await putBack();
    expect(mockKept.get(KEY)).toBe('"first"');
  });

  it('is not made up where there was none', async () => {
    const putBack = await keepVerifier(CLIENT);
    await putBack();
    expect(mockKept.size).toBe(0);
  });

  it('says whether an older build asked for a reset with it', async () => {
    expect(await askedByOldReset(CLIENT)).toBe(false);
    mockKept.set(KEY, '"v3rifier"');
    expect(await askedByOldReset(CLIENT)).toBe(false);
    mockKept.set(KEY, '"v3rifier/recovery"');
    expect(await askedByOldReset(CLIENT)).toBe(true);
  });

  it('never throws, over a store that refuses or a client without a key', async () => {
    mockKept.set(KEY, '"v/recovery"');
    expect(await askedByOldReset({ auth: {} } as unknown as SupabaseClient)).toBe(false);
    await (await keepVerifier({ auth: {} } as unknown as SupabaseClient))();
    (sessionStore.getItem as jest.Mock).mockRejectedValue(new Error('locked'));
    expect(await askedByOldReset(CLIENT)).toBe(false);
    await (await keepVerifier(CLIENT))();
    (sessionStore.getItem as jest.Mock).mockImplementation(async (key: string) => mockKept.get(key) ?? null);
    const putBack = await keepVerifier(CLIENT);
    (sessionStore.setItem as jest.Mock).mockRejectedValueOnce(new Error('locked'));
    await expect(putBack()).resolves.toBeUndefined();
  });
});
