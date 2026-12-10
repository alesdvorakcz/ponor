import { renderHook } from '@testing-library/react-native';

import { db } from './client';
import { useLiveQuery } from './useLiveQuery';
import { useSuspended } from './useSuspended';
import { useTrusted } from './useTrusted';

/**
 * **The two standing hooks (#57).** `useLiveQuery` is replaced and answers by the query it was handed;
 * `readTrusted` and `readSuspended` stay real, since they hold the rules.
 */
jest.mock('./client', () => ({ db: { theAppsOwnDatabase: true } }));
jest.mock('./useLiveQuery', () => ({ useLiveQuery: jest.fn() }));
jest.mock('./settings', () => ({
  ...jest.requireActual('./settings'),
  trustedQuery: jest.fn(() => 'trusted'),
  suspendedQuery: jest.fn(() => 'suspended'),
}));

const mockUseLiveQuery = useLiveQuery as unknown as jest.Mock;

function stored(values: { trusted?: string; suspended?: string }) {
  mockUseLiveQuery.mockImplementation((query: 'trusted' | 'suspended') => {
    const value = values[query];
    return { data: value === undefined ? [] : [{ key: query, value }] };
  });
}

beforeEach(() => mockUseLiveQuery.mockReset());

describe('useSuspended', () => {
  it('is false until an answer arrives, and true once the server says so', async () => {
    stored({});
    expect((await renderHook(() => useSuspended())).result.current).toBe(false);
    stored({ suspended: 'true' });
    expect((await renderHook(() => useSuspended())).result.current).toBe(true);
  });

  it('reads the app’s own database', async () => {
    stored({});
    await renderHook(() => useSuspended());
    expect(db).toEqual({ theAppsOwnDatabase: true });
    expect(mockUseLiveQuery).toHaveBeenCalledWith('suspended');
  });
});

describe('useTrusted', () => {
  it('is true for a trusted diver, false without an answer', async () => {
    stored({ trusted: 'true' });
    expect((await renderHook(() => useTrusted())).result.current).toBe(true);
    stored({});
    expect((await renderHook(() => useTrusted())).result.current).toBe(false);
  });

  it('a suspended diver is not trusted', async () => {
    stored({ trusted: 'true', suspended: 'true' });
    expect((await renderHook(() => useTrusted())).result.current).toBe(false);
  });
});
