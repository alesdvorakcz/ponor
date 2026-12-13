import type { SupabaseClient } from '@supabase/supabase-js';

import { mailLimitReached, MAIL_LIMIT_TIMEOUT_MS } from './mailLimit';

/** A client whose one RPC answers as told. */
function clientAnswering(rpc: () => unknown) {
  const spy = jest.fn((..._args: unknown[]) => rpc());
  return { client: { rpc: spy } as unknown as SupabaseClient, spy };
}

const answering = (data: unknown) => clientAnswering(() => Promise.resolve({ data, error: null })).client;

describe('mailLimitReached (#14)', () => {
  it('asks the server about the one mail that is about to go', async () => {
    const { client, spy } = clientAnswering(() => Promise.resolve({ data: false, error: null }));
    await mailLimitReached(client, 'confirm');
    await mailLimitReached(client, 'reset');
    expect(spy.mock.calls).toEqual([
      ['mail_limit_reached', { p_mail: 'confirm' }],
      ['mail_limit_reached', { p_mail: 'reset' }],
    ]);
  });

  it('passes a real answer on', async () => {
    await expect(mailLimitReached(answering(true), 'confirm')).resolves.toBe(true);
    await expect(mailLimitReached(answering(false), 'confirm')).resolves.toBe(false);
  });

  describe('answers null, not known, when', () => {
    it.each<[string, () => unknown]>([
      ['the server has no such function', () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'no function' } })],
      ['an error comes with an answer', () => Promise.resolve({ data: true, error: { code: '57014' } })],
      ['nothing comes back', () => Promise.resolve({ data: null, error: null })],
      ['the answer is not yes or no', () => Promise.resolve({ data: 'true', error: null })],
      ['the request fails', () => Promise.reject(new TypeError('Network request failed'))],
      ['the client itself throws', () => { throw new Error('no client'); }],
    ])('%s', async (_name, rpc) => {
      await expect(mailLimitReached(clientAnswering(rpc).client, 'reset')).resolves.toBeNull();
    });
  });

  describe('with a server that does not answer', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('stops waiting after three seconds, so a press is never held up for longer', async () => {
      expect(MAIL_LIMIT_TIMEOUT_MS).toBe(3000);
      const settled = jest.fn();
      void mailLimitReached(clientAnswering(() => new Promise(() => {})).client, 'confirm').then(settled);
      await jest.advanceTimersByTimeAsync(2999);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledWith(null);
    });

    it('leaves no timer behind once an answer has come', async () => {
      await mailLimitReached(answering(true), 'confirm');
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
