import { reviewOf } from './reviews';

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
