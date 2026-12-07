import { isOwnPlace, placeStateOf, type PlaceState } from './placeState';

const me = { signedIn: true, userId: 'me' };
const guest = { signedIn: false, userId: null };
const REJECTED = '2026-12-01T00:00:00Z';

type Case = [status: string, rejectedAt: string | null, own: 'created' | 'dirty' | 'other', viewer: 'me' | 'guest', expected: PlaceState];

describe('placeStateOf', () => {
  it.each<Case>([
    // Not the viewer's: public, whatever the row says.
    ['active', null, 'other', 'me', 'public'],
    ['pending', null, 'other', 'me', 'public'],
    ['private', null, 'other', 'me', 'public'],
    ['private', REJECTED, 'other', 'me', 'public'],
    ['active', null, 'other', 'guest', 'public'],
    // The viewer's own, signed in.
    ['active', null, 'created', 'me', 'public'],
    ['pending', null, 'created', 'me', 'inReview'],
    ['private', null, 'created', 'me', 'onlyYours'],
    ['private', REJECTED, 'created', 'me', 'notAdded'],
    // Still waiting to go up: a legacy `active` row goes up shared, so it is in review.
    ['active', null, 'dirty', 'me', 'inReview'],
    ['pending', null, 'dirty', 'me', 'inReview'],
    ['private', null, 'dirty', 'me', 'onlyYours'],
    // A guest's own rows.
    ['active', null, 'dirty', 'guest', 'inReview'],
    ['private', null, 'dirty', 'guest', 'onlyYours'],
    // A status this phone does not word for its own place.
    ['merged', null, 'created', 'me', 'public'],
    ['hidden', null, 'created', 'me', 'public'],
  ])('%s, rejected %s, %s, viewer %s -> %s', (status, rejectedAt, own, who, expected) => {
    const place = {
      status,
      rejectedAt,
      createdBy: own === 'created' ? 'me' : own === 'other' ? 'someone' : null,
      dirty: own === 'dirty',
    };
    expect(placeStateOf(place, who === 'me' ? me : guest)).toBe(expected);
  });
});

describe('isOwnPlace', () => {
  it('is a waiting row for anyone, the creator for a signed-in diver, nobody for a null creator', () => {
    expect(isOwnPlace({ createdBy: null, dirty: true }, guest)).toBe(true);
    expect(isOwnPlace({ createdBy: 'me', dirty: false }, me)).toBe(true);
    expect(isOwnPlace({ createdBy: 'me', dirty: false }, guest)).toBe(false);
    expect(isOwnPlace({ createdBy: null, dirty: false }, { signedIn: true, userId: null })).toBe(false);
  });
});
