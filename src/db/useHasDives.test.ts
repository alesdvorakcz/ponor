import { renderHook } from '@testing-library/react-native';

import { anyDiveQuery } from './dives';
import { createTestDb, type TestDb } from './testDb';
import { dives } from './schema';
import { useHasDives } from './useHasDives';
import { useLiveQuery } from './useLiveQuery';

jest.mock('./client', () => ({ db: { select: () => ({ from: () => ({ where: () => ({ limit: () => 'asked' }) }) }) } }));
jest.mock('./useLiveQuery', () => ({ useLiveQuery: jest.fn() }));

const mockUseLiveQuery = useLiveQuery as unknown as jest.Mock;

/** The rail's question (#143): is there a logbook to add to. Three answers, because a screen with none must not state one. */
it.each([
  ['nothing before the read', { data: [], updatedAt: undefined, error: undefined }, undefined],
  ['no, once it has read an empty logbook', { data: [], updatedAt: new Date(), error: undefined }, false],
  ['yes, once there is a dive', { data: [{ id: 'a' }], updatedAt: new Date(), error: undefined }, true],
  ['nothing when the read failed', { data: [], updatedAt: undefined, error: new Error('locked') }, undefined],
])('says %s', async (_name, live, answer) => {
  mockUseLiveQuery.mockReturnValue(live);
  expect((await renderHook(() => useHasDives())).result.current).toBe(answer);
  expect(mockUseLiveQuery).toHaveBeenCalledWith('asked');
});

describe('the read itself', () => {
  let db: TestDb;
  beforeEach(() => {
    db = createTestDb();
  });
  const add = (id: string, deletedAt: string | null = null) =>
    db.insert(dives).values({ id, date: '2026-09-01', createdAt: 'x', updatedAt: 'x', deletedAt, dirty: true });

  it('fetches one row however long the logbook is, and none of a deleted dive', async () => {
    await add('gone', '2026-09-02');
    expect(await anyDiveQuery(db)).toEqual([]);
    await add('a');
    await add('b');
    const rows = await anyDiveQuery(db);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!)).toEqual(['id']);
  });
});
