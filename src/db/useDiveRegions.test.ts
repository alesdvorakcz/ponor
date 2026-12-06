import { renderHook } from '@testing-library/react-native';

import type { DiveRegion } from '../domain/types';
import { db } from './client';
import { liveRegionsQuery } from './regions';
import { useDiveRegions } from './useDiveRegions';
import { useLiveQuery } from './useLiveQuery';

/**
 * **The region list, live** (#93): the site page's region line names a place's region by its id,
 * and the Sites directory's filter (Task 8) lists them. `useLiveQuery` is faked, as in
 * `useDiveSite.test.ts`: what the hook owns is which query it reads and how rows become its answer;
 * `regions.test.ts` proves the query on a real database.
 */

jest.mock('./client', () => ({ db: { theAppsOwnDatabase: true } }));
jest.mock('./useLiveQuery', () => ({ useLiveQuery: jest.fn() }));
jest.mock('./regions', () => ({
  ...jest.requireActual('./regions'),
  liveRegionsQuery: jest.fn(() => 'the live region query'),
}));

const mockUseLiveQuery = useLiveQuery as unknown as jest.Mock;
const mockQuery = liveRegionsQuery as unknown as jest.Mock;

const ANSWERED = new Date('2026-12-04T09:15:00.000Z');
const bali: DiveRegion = {
  id: 'r-bali',
  name: 'Bali',
  countries: ['ID'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};
const redSea: DiveRegion = { ...bali, id: 'r-red', name: 'Red Sea', countries: ['EG'] };

function stub(state: { data?: DiveRegion[]; updatedAt?: Date; error?: Error }) {
  mockUseLiveQuery.mockImplementation(() => ({ data: state.data ?? [], error: state.error, updatedAt: state.updatedAt }));
}

beforeEach(() => jest.clearAllMocks());

it('reads the live region list from the app’s database', async () => {
  stub({ data: [bali], updatedAt: ANSWERED });
  await renderHook(() => useDiveRegions());
  expect(mockQuery).toHaveBeenCalledWith(db);
  expect(mockUseLiveQuery).toHaveBeenCalledWith('the live region query');
});

it('hands over the regions and finds each by its id', async () => {
  stub({ data: [bali, redSea], updatedAt: ANSWERED });
  const { result } = await renderHook(() => useDiveRegions());
  expect(result.current.regions).toEqual([bali, redSea]);
  expect(result.current.byId.get('r-red')).toBe(redSea);
  expect(result.current.byId.get('r-nowhere')).toBeUndefined();
  expect(result.current.resolved).toBe(true);
  expect(result.current.error).toBeUndefined();
});

it('says it has not answered before the read has', async () => {
  stub({});
  const { result } = await renderHook(() => useDiveRegions());
  expect(result.current.regions).toEqual([]);
  expect(result.current.byId.size).toBe(0);
  expect(result.current.resolved).toBe(false);
});

it('reports a read that failed', async () => {
  const failure = new Error('no table');
  stub({ error: failure });
  const { result } = await renderHook(() => useDiveRegions());
  expect(result.current.resolved).toBe(true);
  expect(result.current.error).toBe(failure);
});
