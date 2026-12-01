import { act, renderHook } from '@testing-library/react-native';
import { sql } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { setActiveLanguage } from '../i18n';
import { db } from './client';
import { createDive, softDeleteDive } from './dives';
import { gearItemRowsQuery, gearUseRowsQuery } from './gearItems';
import { createTestDb } from './testDb';
import { useGearItems, useGearUse } from './useGearItems';

/**
 * The hook's own wiring, which nothing else can reach: every screen that reads it will
 * `jest.mock` the whole module, so `error` and `resolved` are covered here or nowhere. They are
 * what tell "couldn't load your gear" from "you have none yet" on Settings, and from "may have
 * been deleted" on the item page.
 *
 * `useLiveQuery` is replaced wholesale — it needs a real reactive database — and `./client` with
 * it, since importing it opens one. `gearItemRowsQuery` and `gearUseRowsQuery` are stubbed only
 * so they can be asked what they were handed; **`toGearItems` and `countGearUse` stay real**,
 * because they are the halves of the two pipelines with a rule in them (`compareGear`, and what
 * counts as a use), and stubbing them would leave this file asserting its own idea of the answer.
 */
jest.mock('./client', () => ({ db: { theAppsOwnDatabase: true } }));
jest.mock('drizzle-orm/expo-sqlite', () => ({ useLiveQuery: jest.fn() }));
jest.mock('./gearItems', () => ({
  ...jest.requireActual('./gearItems'),
  gearItemRowsQuery: jest.fn(() => 'the live rows query'),
  gearUseRowsQuery: jest.fn(() => 'the live use query'),
}));

const mockUseLiveQuery = useLiveQuery as unknown as jest.Mock;
const mockRowsQuery = gearItemRowsQuery as unknown as jest.Mock;
const mockUseRowsQuery = gearUseRowsQuery as unknown as jest.Mock;
/** The query itself, unstubbed — what `useGearUse`'s rows are read with below. */
const realUseRowsQuery = jest.requireActual<typeof import('./gearItems')>('./gearItems').gearUseRowsQuery;

let seq = 0;
const row = (over: Record<string, unknown> = {}) => ({
  id: `item-${String(seq++).padStart(4, '0')}`,
  name: 'Big Blue',
  type: 'torch',
  retiredAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

/**
 * `mockImplementation`, never `mockReturnValue`: the real `useLiveQuery` hands back a fresh
 * object each render, and a stub modelling one frozen answer is the fiction that once let this
 * repo ship a screen looping forever behind a green suite.
 *
 * **`data` defaults to `[]`, not `undefined`, and `updatedAt` is what says the query has
 * answered**, because that is what the real hook does: it seeds `[]` for a `db.select()` builder
 * and sets `updatedAt` only when rows arrive (`isResolved`, db/liveQuery.ts). A stub handing back
 * `undefined` models a state this app's reads never reach.
 */
function stubQuery(state: { data?: unknown[]; error?: Error; updatedAt?: Date }) {
  mockUseLiveQuery.mockImplementation(() => ({
    data: state.data ?? [],
    error: state.error,
    updatedAt: state.updatedAt,
  }));
}

/** A stand-in for the moment the rows landed; `isResolved` reads its presence, never its value. */
const ANSWERED = new Date('2026-12-01T09:15:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  setActiveLanguage('en');
});

it('re-sorts an unnamed item by its type word when the language changes', async () => {
  // Same type, so the label decides: "Tiger" < "Torch" in English, but "Svítilna" < "Tiger" in Czech.
  const named = row({ id: 'a', name: 'Tiger', type: 'torch' });
  const unnamed = row({ id: 'b', name: null, type: 'torch' });
  stubQuery({ data: [named, unnamed], updatedAt: ANSWERED });
  const { result } = await renderHook(() => useGearItems());
  expect(result.current.items.map((item) => item.id)).toEqual(['a', 'b']);

  await act(async () => {
    setActiveLanguage('cs');
  });
  expect(result.current.items.map((item) => item.id)).toEqual(['b', 'a']);
});

it('hands back the error the read failed with, rather than an empty gear list', async () => {
  const failed = new Error('disk full');
  stubQuery({ error: failed });
  const { result } = await renderHook(() => useGearItems());
  expect(result.current.error).toBe(failed);
  expect(result.current.items).toEqual([]);
});

it('reports no error when the read succeeded', async () => {
  stubQuery({ data: [row({ name: 'Hydros', type: 'bcd' })], updatedAt: ANSWERED });
  const { result } = await renderHook(() => useGearItems());
  expect(result.current.error).toBeUndefined();
  expect(result.current.items.map((item) => item.name)).toEqual(['Hydros']);
});

/**
 * `error` is not `useLiveQuery`'s own: that hook sets it in its failure paths and never clears
 * it, so a field forwarded raw would stand over every later read that succeeds. The rule lives in
 * `useCurrentError` (db/liveQuery.ts) and its suite covers its cases; this is the wiring.
 */
describe('a failure that is no longer what the read says', () => {
  it('stops reporting it once a later read succeeds', async () => {
    const failed = new Error('disk full');
    stubQuery({ error: failed });
    const { result, rerender } = await renderHook(() => useGearItems());
    expect(result.current.error).toBe(failed);

    // A recovered read: the same error object still in `useLiveQuery`'s state, with rows and an
    // `updatedAt` that arrived after it.
    stubQuery({ data: [row()], error: failed, updatedAt: ANSWERED });
    await rerender(undefined);

    expect(result.current.error).toBeUndefined();
    expect(result.current.items.length).toBe(1);
  });

  it('goes on reporting one that is still the last thing the read said', async () => {
    const failed = new Error('disk full');
    stubQuery({ data: [row()], updatedAt: ANSWERED });
    const { result, rerender } = await renderHook(() => useGearItems());
    expect(result.current.error).toBeUndefined();

    stubQuery({ data: [row()], error: failed, updatedAt: ANSWERED });
    await rerender(undefined);
    expect(result.current.error).toBe(failed);

    await rerender(undefined);
    expect(result.current.error).toBe(failed);
  });
});

/**
 * `items` is `[]` before the read answers, for a diver with no gear and for a read that failed;
 * `resolved` is what tells the first apart. Each case is a screen behaviour: stay silent, say
 * "you have none", say "couldn't read them", and never hang on a failure.
 */
describe('resolved', () => {
  it('is false while the query has not answered', async () => {
    stubQuery({});
    const { result } = await renderHook(() => useGearItems());
    expect(result.current.resolved).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeUndefined();
  });

  it('is true once the query has answered with no items at all', async () => {
    stubQuery({ data: [], updatedAt: ANSWERED });
    const { result } = await renderHook(() => useGearItems());
    expect(result.current.resolved).toBe(true);
    expect(result.current.items).toEqual([]);
  });

  it('is true for a read that failed, so a screen waiting on it cannot hang', async () => {
    // `useLiveQuery` never sets `updatedAt` on a rejection, so an `updatedAt`-only rule would
    // leave a failed read unresolved for ever, and the item page would never say why.
    stubQuery({ error: new Error('disk full') });
    const { result } = await renderHook(() => useGearItems());
    expect(result.current.resolved).toBe(true);
    expect(result.current.error).toBeDefined();
  });
});

// The rest of the pipeline in one assertion: the rows go through `toGearItems`, so through
// `compareGear`, and a retired item stays in the list. Stubbed in an order that is neither the
// answer nor its reverse.
it('sorts what the query hands back through the one comparator, retired items included', async () => {
  stubQuery({
    data: [
      row({ name: 'Jets', type: 'fins' }),
      row({ name: 'Old Apeks', type: 'regulator', retiredAt: '2026-11-01T00:00:00.000Z' }),
      row({ name: 'Seabob', type: 'scooter' }),
      row({ name: 'Hydros', type: 'bcd' }),
    ],
    updatedAt: ANSWERED,
  });
  const { result } = await renderHook(() => useGearItems());
  expect(result.current.items.map((item) => item.name)).toEqual(['Old Apeks', 'Hydros', 'Jets', 'Seabob']);
});

// The wire itself: the app's own database, through the shared query rather than a second one
// written here — `listGearItems` and this hook are built from the same two parts so they cannot
// diverge.
it('reads through the shared query, against the app’s own database', async () => {
  stubQuery({ data: [], updatedAt: ANSWERED });
  await renderHook(() => useGearItems());
  expect(mockRowsQuery).toHaveBeenCalledWith(db);
  expect(mockUseLiveQuery).toHaveBeenCalledWith('the live rows query');
});

/**
 * **How often each item is used (#58)**, counted over the live dives: *Dives* are logged dives
 * holding the id, *Holders* dives of any status, so a plan's item is never offered for deleting.
 *
 * The rows are the real query's over a real database rather than a fixture — the stub stands in
 * for `useLiveQuery`'s reactivity alone — so a query that let a deleted dive through, or one
 * that dropped the planned ones, shows up here as a wrong number.
 */
describe('useGearUse', () => {
  const REG = '0192aaaa-0000-7000-8000-0000000000a1';
  const TORCH = '0192aaaa-0000-7000-8000-0000000000a2';

  /** The live dives' rows, read the way the hook asks for them, from a database seeded by `seed`. */
  async function rowsAfter(seed: (testDb: ReturnType<typeof createTestDb>) => Promise<void>) {
    const testDb = createTestDb();
    await seed(testDb);
    return realUseRowsQuery(testDb);
  }

  it('counts a logged dive in both numbers, a planned one in holders only, and a deleted one in neither', async () => {
    const rows = await rowsAfter(async (testDb) => {
      await createDive(testDb, { date: '2026-11-20', gear: [REG, TORCH] });
      await createDive(testDb, { date: '2026-12-24', status: 'planned', gear: [REG] });
      const gone = await createDive(testDb, { date: '2026-11-21', gear: [REG, TORCH] });
      await softDeleteDive(testDb, gone.id);
    });
    stubQuery({ data: rows, updatedAt: ANSWERED });

    const { result } = await renderHook(() => useGearUse());

    expect(result.current.use.get(REG)).toEqual({ dives: 1, holders: 2 });
    expect(result.current.use.get(TORCH)).toEqual({ dives: 1, holders: 1 });
    expect(result.current.resolved).toBe(true);
    expect(result.current.error).toBeUndefined();
  });

  it('counts nothing for a dive whose list is corrupt, and does not throw', async () => {
    const rows = await rowsAfter(async (testDb) => {
      await createDive(testDb, { date: '2026-11-20', gear: [REG] });
      const bad = await createDive(testDb, { date: '2026-11-21' });
      await testDb.run(sql`update dives set gear = ${'[{"truncated'} where id = ${bad.id}`);
    });
    stubQuery({ data: rows, updatedAt: ANSWERED });

    const { result } = await renderHook(() => useGearUse());

    expect([...result.current.use.entries()]).toEqual([[REG, { dives: 1, holders: 1 }]]);
  });

  it('is unresolved and empty before the query has answered', async () => {
    stubQuery({});
    const { result } = await renderHook(() => useGearUse());
    expect(result.current.resolved).toBe(false);
    expect(result.current.use.size).toBe(0);
    expect(result.current.error).toBeUndefined();
  });

  it('says the read failed, rather than handing back a map that reads as nothing used', async () => {
    // A failure resolves the read (`isResolved`), and its map is empty — every item would read
    // Holders 0, and the item page would offer *Delete item* for gear that is in use. `error`
    // is what tells "could not count" from "never used".
    const failed = new Error('disk full');
    stubQuery({ error: failed });
    const { result } = await renderHook(() => useGearUse());
    expect(result.current.resolved).toBe(true);
    expect(result.current.error).toBe(failed);
    expect(result.current.use.size).toBe(0);
  });

  it('stops reporting a failure once a later read succeeds', async () => {
    // `useCurrentError`'s rule, wired: `useLiveQuery` never clears its own `error`.
    const failed = new Error('disk full');
    stubQuery({ error: failed });
    const { result, rerender } = await renderHook(() => useGearUse());
    expect(result.current.error).toBe(failed);

    stubQuery({ data: [{ status: 'logged', gear: [REG] }], error: failed, updatedAt: ANSWERED });
    await rerender(undefined);

    expect(result.current.error).toBeUndefined();
    expect(result.current.use.get(REG)).toEqual({ dives: 1, holders: 1 });
  });

  it('reads through its query, against the app’s own database', async () => {
    stubQuery({ data: [], updatedAt: ANSWERED });
    await renderHook(() => useGearUse());
    expect(mockUseRowsQuery).toHaveBeenCalledWith(db);
    expect(mockUseLiveQuery).toHaveBeenCalledWith('the live use query');
  });
});
