import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { SupabaseClient } from '@supabase/supabase-js';

import { placeReviews } from '../testing/reviewFixtures';
import {
  blockDiver,
  fetchBlocks,
  fetchDiverPage,
  fetchPlaceReviews,
  fetchReviewPage,
  REVIEW_RPC,
  reviewOf,
  unblockDiver,
} from './reviews';

const ID = '11111111-1111-7111-8111-111111111111';

describe('reviewOf', () => {
  it('reads a site’s review as anybody gets it, with no standing on it or its updates', () => {
    expect(
      reviewOf({
        id: ID, name: 'Ana M.', username: 'ana.m', day: '2026-05-20', rating: 4, words: 'A wall.',
        max_depth_m: 33.8, water_temp_c: 19, visibility: 'high', visibility_m: null, waves: 0, current: 2, surge: null, weather: 'sunny',
        updates: [{ day: '2026-06-01', words: 'The buoy is back.', rating: null }],
      }),
    ).toEqual({
      id: ID, name: 'Ana M.', username: 'ana.m', day: '2026-05-20', rating: 4, words: 'A wall.',
      maxDepthM: 33.8, waterTempC: 19, visibility: 'high', visibilityM: null, waves: 0, current: 2, surge: null, weather: 'sunny',
      boat: null, guides: null, safety: null, value: null, divesWith: null,
      updates: [{ id: null, day: '2026-06-01', words: 'The buoy is back.', rating: null, standing: null }],
      standing: null,
    });
  });

  it('reads where it stands for its writer and the admin', () => {
    const review = reviewOf({
      id: ID, rating: 1, state: 'hidden', hidden_reason: 'Names a person.', editable_until: 'infinity', boat: 2, dives_with: 7,
      updates: [{ id: ID, words: 'x', state: 'held', hidden_reason: null, editable_until: null }],
    });
    expect(review?.standing).toEqual({ state: 'hidden', hiddenReason: 'Names a person.', editableUntil: 'infinity' });
    expect(review?.updates[0]?.standing).toEqual({ state: 'held', hiddenReason: null, editableUntil: null });
    expect([review?.boat, review?.divesWith]).toEqual([2, 7]);
  });

  it('never reads a state it does not know as public', () => {
    expect(reviewOf({ id: ID, rating: 3, state: 'later' })?.standing?.state).toBe('held');
  });

  it('is null without an id or a rating, and does not throw on odd data', () => {
    for (const odd of [null, undefined, 'x', [], {}, { id: ID }, { rating: 4 }, { id: 5, rating: 4 }, { id: ID, rating: Number.NaN }]) {
      expect(reviewOf(odd)).toBeNull();
    }
    expect(reviewOf({ id: ID, rating: 4, updates: 'none', words: 7, max_depth_m: '12' })).toMatchObject({ updates: [], words: null, maxDepthM: null });
  });
});

describe('the calls a page with reviews makes', () => {
  type Answer = { data?: unknown; error?: unknown };
  function server(...answers: Answer[]) {
    const calls: [string, unknown][] = [];
    const client = {
      rpc: async (fn: string, args?: unknown) => {
        calls.push([fn, args]);
        return { data: null, error: null, ...answers.shift() };
      },
    } as unknown as SupabaseClient;
    return { client, calls };
  }
  const row = { id: ID, rating: 4, words: 'A wall.', day: '2026-05-20' };

  it('asks for a place by the server’s word for it, and reads the averages, the counts and the three lists', async () => {
    const { client, calls } = server({
      data: {
        figures: {
          rating: { average: 4.3, divers: 41 },
          visibility_m: { low: 8, high: 30, dives: 58 },
          visibility: { value: 'high', dives: 60 },
          current: { value: 1, dives: 61 },
          water_temp_c: { low: 14, high: 26, dives: 74 },
          water_by_month: [null, null, null, { average: 15.2, dives: 4 }],
          boat: { average: 3.9, divers: 7 },
        },
        counts: { words: 24, stars: 31 },
        mine: { ...row, state: 'public' },
        reviews: [row, { rating: 3 }],
        stars: 'odd',
      },
    });
    const read = await fetchPlaceReviews(client, 'center', ID, 10);
    expect(calls).toEqual([['place_reviews', { p_kind: 'centre', p_id: ID, p_limit: 10 }]]);
    expect(read).toMatchObject({
      rating: { average: 4.3, divers: 41 },
      site: {
        visibilityM: { low: 8, high: 30, dives: 58 },
        visibility: { value: 'high', dives: 60 },
        current: { value: 1, dives: 61 },
        waterTempC: { low: 14, high: 26, dives: 74 },
      },
      aspects: { boat: { average: 3.9, divers: 7 }, guides: null, safety: null, value: null },
      counts: { words: 24, stars: 31 },
      mine: { id: ID, standing: { state: 'public' } },
      stars: [],
    });
    expect(read?.site.waterByMonth).toHaveLength(12);
    expect(read?.site.waterByMonth?.[3]).toEqual({ average: 15.2, dives: 4 });
    expect(read?.site.waterByMonth?.[11]).toBeNull();
    expect(read?.reviews).toHaveLength(1);
  });

  it('is null for a place the server has nothing to say about, and has nothing in it for an empty answer', async () => {
    const { client, calls } = server({ data: null }, { data: {} });
    expect(await fetchPlaceReviews(client, 'site', ID)).toBeNull();
    expect(calls[0]).toEqual(['place_reviews', { p_kind: 'site', p_id: ID }]);
    expect(await fetchPlaceReviews(client, 'site', ID)).toEqual(placeReviews());
  });

  it('asks for the next page by where the last one ended', async () => {
    const { client, calls } = server({ data: { reviews: [row], next: { day: '2026-05-20', id: ID } } }, { data: null });
    expect(await fetchReviewPage(client, { kind: 'site', id: 'p', withWords: false, limit: 20, after: null })).toMatchObject({ next: { day: '2026-05-20', id: ID } });
    expect(await fetchReviewPage(client, { kind: 'site', id: 'p', withWords: true, limit: 20, after: { day: 'd', id: 'x' } })).toEqual({ reviews: [], next: null });
    expect(calls).toEqual([
      ['review_list', { p_kind: 'site', p_id: 'p', p_with_words: false, p_limit: 20, p_after_day: null, p_after: null }],
      ['review_list', { p_kind: 'site', p_id: 'p', p_with_words: true, p_limit: 20, p_after_day: 'd', p_after: 'x' }],
    ]);
  });

  it('reads a diver’s page by a review, and drops a review that names no place', async () => {
    const { client, calls } = server({ data: { name: null, username: 'marek.h', dives: null, count: 12, reviews: [{ ...row, place: { kind: 'centre', id: 'c', name: 'Nautica' } }, row], next: null } }, { data: null });
    expect(await fetchDiverPage(client, ID, 20, null)).toMatchObject({
      name: null, username: 'marek.h', dives: null, count: 12, next: null,
      reviews: [{ id: ID, place: { kind: 'center', id: 'c', name: 'Nautica' } }],
    });
    expect(calls[0]).toEqual(['diver_reviews', { p_review: ID, p_limit: 20, p_after_day: null, p_after: null }]);
    expect(await fetchDiverPage(client, ID, 20, null)).toBeNull();
  });

  it('blocks by a review, lets back by the block, and lists whom the reader blocks', async () => {
    const { client, calls } = server({}, {}, { data: [{ id: 'b1', name: 'Marek H.', username: 'marek.h' }, { name: 'x' }] });
    await blockDiver(client, ID);
    await unblockDiver(client, 'b1');
    expect(await fetchBlocks(client)).toEqual([{ id: 'b1', name: 'Marek H.', username: 'marek.h' }]);
    expect(calls).toEqual([['block_diver', { p_review: ID }], ['unblock_diver', { p_id: 'b1' }], ['my_blocks', undefined]]);
  });

  it('throws what the server refused, without its words', async () => {
    const { client } = server({ error: { message: 'secret detail', code: 'PGRST202' } });
    await expect(fetchBlocks(client)).rejects.toThrow('my_blocks: the server refused the call');
  });

  it('names only functions the migration declares', () => {
    const sql = readFileSync(path.join(__dirname, '../../supabase/migrations/20260902091800_reviews.sql'), 'utf8');
    for (const name of Object.values(REVIEW_RPC)) expect(sql).toContain(`create or replace function public.${name}(`);
  });
});
