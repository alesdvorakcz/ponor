import { reviewStatusOf, type HeldPlace } from './reviewStatus';

/**
 * The fake server's copy of file 10's `place_review_status`, held to the same cases as
 * `supabase/tests/review.sql` (#54). The names match that file's `\echo case:` lines, so a case
 * changed on one side is easy to find on the other. The owner's own writes (Studio, the import)
 * pass the trigger untouched and never reach this function, so that case has no row here.
 */

const WHEN = '2026-12-01T09:00:00.000Z';
const held = (status: string, more: Partial<HeldPlace> = {}): HeldPlace => ({
  status,
  approvedAt: null,
  rejectedAt: null,
  createdBy: 'a-diver',
  ...more,
});

const PENDING = { status: 'pending', approve: false } as const;
const PRIVATE = { status: 'private', approve: false } as const;
const PUBLIC = { status: 'active', approve: true } as const;

describe('reviewStatusOf — what a pushed place becomes (#54)', () => {
  it.each([
    ['pending wish stays pending', null, 'pending', false, true, false, PENDING],
    ['private wish stays private', null, 'private', true, true, false, PRIVATE],
    ["an old build's active is a share", null, 'active', false, true, false, PENDING],
    ['a word the server does not know is a share', null, 'published', false, true, false, PENDING],
    ['a place pushed with no status is a share', null, null, false, true, false, PENDING],
    ['trusted share is public', null, 'pending', true, true, false, PUBLIC],
    ["trusted share is public, an old build's active too", null, 'active', true, true, false, PUBLIC],
    ['share without a position stays private', null, 'pending', false, false, false, PRIVATE],
    ["share without a position stays private, a trusted diver's too", null, 'active', true, false, false, PRIVATE],
    [
      'a rejected place shared again by a trusted diver goes to review',
      held('private', { rejectedAt: WHEN }),
      'pending',
      true,
      true,
      false,
      PENDING,
    ],
    [
      'a rejected place kept to its creator stays private',
      held('private', { rejectedAt: WHEN }),
      'private',
      false,
      true,
      false,
      PRIVATE,
    ],
    ['removing the position of a place in review makes it private', held('pending'), 'pending', false, false, false, PRIVATE],
    ['a place in review stays in review', held('pending'), 'pending', false, true, false, PENDING],
    ['a place in review is taken back', held('pending'), 'private', false, true, false, PRIVATE],
    ['a private place is shared', held('private'), 'pending', false, true, false, PENDING],
    ['a place in review goes public once its creator is trusted', held('pending'), 'pending', true, true, false, PUBLIC],
    // Review Focus 1: a guest's first push — one place from a build ≤ 16, two from this one.
    ["a guest's first push shares a legacy active place", null, 'active', false, true, false, PENDING],
    ["a guest's first push keeps a private place private", null, 'private', false, true, false, PRIVATE],
    ["a guest's first push keeps a private place without a position private", null, 'private', false, false, false, PRIVATE],
    // A pushed tombstone is never a share: a held place keeps its status, a new one is private.
    [
      "a trusted creator's tombstone of a place in review keeps it in review, unapproved",
      held('pending'),
      'pending',
      true,
      true,
      true,
      PENDING,
    ],
    ['a place made and deleted before its first push stays private', null, 'pending', false, true, true, PRIVATE],
    ["a trusted diver's place made and deleted before its first push stays private", null, 'active', true, true, true, PRIVATE],
    ['a tombstone of a place in review keeps its status whatever it carries', held('pending'), 'private', false, true, true, PENDING],
    ['a tombstone of a private place stays private', held('private'), 'pending', true, true, true, PRIVATE],
  ] as const)('%s', (_case, place, wish, trusted, hasPosition, deleted, expected) => {
    // The phone has pulled what the server holds, so it has seen any rejection there is.
    const seenRejectedAt = place?.rejectedAt ?? null;
    expect(reviewStatusOf({ held: place, wish, trusted, hasPosition, deleted, seenRejectedAt })).toEqual(expected);
  });

  // file 4's step before the trigger: a share of a rejected place counts only from a phone that has seen the rejection.
  const EARLIER = '2026-11-30T09:00:00.000Z';
  it.each([
    ['a share from a phone that has not seen the rejection keeps the place private', null, false],
    ["a share from a phone that has not seen the rejection keeps the place private, a trusted diver's too", null, true],
    ['a share from a phone that has seen only an earlier rejection keeps the place private', EARLIER, false],
  ] as const)('%s', (_case, seenRejectedAt, trusted) => {
    const place = held('private', { rejectedAt: WHEN });
    expect(reviewStatusOf({ held: place, wish: 'pending', trusted, hasPosition: true, deleted: false, seenRejectedAt })).toEqual(
      PRIVATE,
    );
  });

  it('counts a share from a phone holding the rejection in another spelling of the same instant', () => {
    const place = held('private', { rejectedAt: '2026-12-01T09:00:00.000+00:00' });
    expect(
      reviewStatusOf({ held: place, wish: 'pending', trusted: false, hasPosition: true, deleted: false, seenRejectedAt: WHEN }),
    ).toEqual(PENDING);
  });

  it.each([
    ['a public place', held('active', { approvedAt: WHEN })],
    ['a merged place', held('merged')],
    ['a hidden place', held('hidden')],
    ['a merged place that was public', held('merged', { approvedAt: WHEN })],
  ])('keeps %s as the server holds it, whatever is pushed', (_case, place) => {
    for (const wish of ['private', 'pending', 'active', null]) {
      for (const trusted of [false, true]) {
        for (const hasPosition of [false, true]) {
          for (const deleted of [false, true]) {
            expect(reviewStatusOf({ held: place, wish, trusted, hasPosition, deleted, seenRejectedAt: null })).toBe('held');
          }
        }
      }
    }
  });
});
