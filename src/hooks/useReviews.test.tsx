import { act, renderHook, waitFor } from '@testing-library/react-native';

import { reviewsChanged } from '../cloud/reviewsChanged';
import { useAuthSession } from '../cloud/useAuthSession';
import { useBlocks, useDiverPages, usePlaceReviews, useReviewPages } from './useReviews';

const mockState: { cloud: unknown } = { cloud: null };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockState.cloud;
  },
}));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));

const as = (id: string | null, resolved = true) => (useAuthSession as jest.Mock).mockReturnValue({ session: id === null ? null : { user: { id } }, resolved });
let rpc: jest.Mock;
const ok = (data: unknown) => ({ data, error: null });
const refused = { data: null, error: { code: 'XX' } };
const row = (id: string, day = '2026-05-20') => ({ id, rating: 4, words: id, day });
const place = (words: number) => ({ counts: { words, stars: 0 }, reviews: [] });

beforeEach(() => {
  rpc = jest.fn(async () => ok(place(1)));
  mockState.cloud = { configured: true, client: { rpc } };
  as(null);
});

const wordsOf = (answer: ReturnType<typeof usePlaceReviews>) => (answer.kind === 'ready' ? answer.data?.counts.words : answer.kind);

describe('usePlaceReviews', () => {
  it('waits for a place and for who asks, then asks once', async () => {
    as(null, false);
    const { result, rerender } = await renderHook(({ id }: { id?: string }) => usePlaceReviews('site', id), { initialProps: {} });
    expect(result.current.kind).toBe('loading');
    await rerender({ id: 's1' });
    expect(rpc).not.toHaveBeenCalled();
    as(null);
    await rerender({ id: 's1' });
    await waitFor(() => expect(wordsOf(result.current)).toBe(1));
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('asks again after a block and keeps what it has meanwhile, but not when that ask fails: the blocked words would stay', async () => {
    const { result } = await renderHook(() => usePlaceReviews('site', 's1'));
    await waitFor(() => expect(wordsOf(result.current)).toBe(1));
    let answer: (value: unknown) => void = () => undefined;
    rpc.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await act(async () => reviewsChanged());
    expect(wordsOf(result.current)).toBe(1);
    await act(async () => answer(ok(place(0))));
    expect(wordsOf(result.current)).toBe(0);
    rpc.mockResolvedValueOnce(refused);
    await act(async () => reviewsChanged());
    expect(result.current).toMatchObject({ kind: 'failed', lost: true });
    rpc.mockResolvedValueOnce(refused);
    await act(async () => reviewsChanged());
    expect(result.current).toMatchObject({ kind: 'failed', lost: true });
  });

  it('never shows one account what was answered to another', async () => {
    as('ana');
    const { result, rerender } = await renderHook(() => usePlaceReviews('site', 's1'));
    await waitFor(() => expect(wordsOf(result.current)).toBe(1));
    rpc.mockReturnValue(new Promise(() => undefined));
    as('petr');
    await rerender(undefined);
    expect(result.current.kind).toBe('loading');
  });

  it('fails where nothing answers, and with no backend, and can be asked again', async () => {
    rpc.mockResolvedValueOnce(refused);
    const { result } = await renderHook(() => usePlaceReviews('site', 's1'));
    await waitFor(() => expect(result.current).toMatchObject({ kind: 'failed', lost: false }));
    await act(async () => result.current.again());
    await waitFor(() => expect(wordsOf(result.current)).toBe(1));
    mockState.cloud = { configured: false };
    const other = await renderHook(() => usePlaceReviews('site', 's2'));
    await waitFor(() => expect(other.result.current.kind).toBe('failed'));
  });
});

describe('a list that comes in pages', () => {
  const next = { day: '2026-05-20', id: 'b' };

  it('reads on from where it ended, one page at a time, and shows a row that came twice once', async () => {
    rpc.mockResolvedValueOnce(ok({ reviews: [row('a'), row('b')], next })).mockResolvedValueOnce(ok({ reviews: [row('b'), row('c')], next: null }));
    const { result } = await renderHook(() => useReviewPages('site', 's1', true));
    await waitFor(() => expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b']));
    expect(result.current.hasMore).toBe(true);
    await act(async () => {
      result.current.more();
      result.current.more();
    });
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(result.current.hasMore).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({ p_after_day: '2026-05-20', p_after: 'b' });
    await act(async () => result.current.more());
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('keeps its rows when a page fails, says so, and goes on from there', async () => {
    rpc.mockResolvedValueOnce(ok({ reviews: [row('a')], next })).mockResolvedValueOnce(refused).mockResolvedValueOnce(ok({ reviews: [row('c')], next: null }));
    const { result } = await renderHook(() => useReviewPages('site', 's1', true));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(async () => result.current.more());
    expect(result.current).toMatchObject({ stuck: true, hasMore: true });
    await act(async () => result.current.more());
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'c']);
    expect(result.current.stuck).toBe(false);
  });

  it('starts over after a block, without the pages it had added', async () => {
    rpc.mockResolvedValueOnce(ok({ reviews: [row('a')], next })).mockResolvedValueOnce(ok({ reviews: [row('c')], next: null })).mockResolvedValueOnce(ok({ reviews: [row('a')], next: null }));
    const { result } = await renderHook(() => useReviewPages('site', 's1', true));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(async () => result.current.more());
    expect(result.current.rows).toHaveLength(2);
    await act(async () => reviewsChanged());
    await waitFor(() => expect(result.current.rows.map((r) => r.id)).toEqual(['a']));
    expect(result.current.hasMore).toBe(false);
  });

  it('asks nothing for the half the page does not show', async () => {
    await renderHook(() => useReviewPages('site', 's1', null));
    expect(rpc).not.toHaveBeenCalled();
  });
});

it('a diver’s page has who they are over the rows, and is gone when the review can no longer be read', async () => {
  rpc.mockResolvedValueOnce(ok({ name: 'Marek H.', username: 'marek.h', dives: 214, count: 12, reviews: [{ ...row('a'), place: { kind: 'site', id: 's1', name: 'Teti' } }], next: null }));
  const { result } = await renderHook(() => useDiverPages('a'));
  await waitFor(() => expect(result.current.head).toEqual({ name: 'Marek H.', username: 'marek.h', dives: 214, count: 12 }));
  expect(result.current.gone).toBe(false);
  rpc.mockResolvedValueOnce(ok(null));
  await act(async () => reviewsChanged());
  await waitFor(() => expect(result.current.gone).toBe(true));
});

it('asks whom a diver blocks only when somebody is signed in', async () => {
  const { rerender } = await renderHook(({ signedIn }: { signedIn: boolean }) => useBlocks(signedIn), { initialProps: { signedIn: false } });
  expect(rpc).not.toHaveBeenCalled();
  as('ana');
  await rerender({ signedIn: true });
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('my_blocks', undefined));
});

it('keeps the list of whom a diver blocks when a later read of it fails: it is the way to let them back', async () => {
  as('ana');
  rpc.mockResolvedValueOnce(ok([{ id: 'b1', name: 'Marek H.', username: 'marek.h' }]));
  const { result } = await renderHook(() => useBlocks(true));
  await waitFor(() => expect(result.current.kind).toBe('ready'));
  rpc.mockResolvedValueOnce(refused);
  await act(async () => reviewsChanged());
  expect(result.current).toMatchObject({ kind: 'ready', data: [{ id: 'b1' }] });
});
