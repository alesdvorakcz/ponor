import { canSave, sharingLine, suggestLine, type SharingChoice } from './placeSharing';
import { type PlaceKind } from './placePicker';
import { type PlaceState } from './placeState';

const kinds: PlaceKind[] = ['site', 'center'];

describe('sharingLine, a new place', () => {
  const line = (kind: PlaceKind, choice: SharingChoice, trusted: boolean, hasPosition: boolean) =>
    sharingLine({ kind, mode: 'new', state: null, choice, trusted, hasPosition, suspended: false });

  test.each(kinds)('%s: the caption table, row by row', (kind) => {
    expect(line(kind, 'everyone', false, true)).toEqual({ key: `newPlace.sharing.${kind}.everyone`, ink: false });
    expect(line(kind, 'everyone', true, true)).toEqual({ key: `newPlace.sharing.${kind}.trusted`, ink: false });
    expect(line(kind, 'onlyMe', false, true)).toEqual({ key: `newPlace.sharing.${kind}.onlyMe`, ink: false });
    expect(line(kind, 'onlyMe', true, false)).toEqual({ key: `newPlace.sharing.${kind}.onlyMe`, ink: false });
  });

  test.each(kinds)('%s: Everyone with no position outranks the others, for a trusted diver too, in ink', (kind) => {
    expect(line(kind, 'everyone', false, false)).toEqual({ key: 'newPlace.sharing.needsPosition', ink: true });
    expect(line(kind, 'everyone', true, false)).toEqual({ key: 'newPlace.sharing.needsPosition', ink: true });
  });
});

describe('sharingLine, an edit', () => {
  const line = (state: PlaceState, choice: SharingChoice, trusted = false, hasPosition = true) =>
    sharingLine({ kind: 'site', mode: 'edit', state, choice, trusted, hasPosition, suspended: false });

  test('a place in review: Everyone says in review, Only me says it leaves review', () => {
    expect(line('inReview', 'everyone')).toEqual({ key: 'newPlace.sharing.site.inReview', ink: false });
    expect(line('inReview', 'everyone', true)).toEqual({ key: 'newPlace.sharing.site.inReview', ink: false });
    expect(line('inReview', 'onlyMe')).toEqual({ key: 'newPlace.sharing.site.leaveReview', ink: false });
  });

  test('a place only yours: Only me says so, Everyone reads as a new place would', () => {
    expect(line('onlyYours', 'onlyMe')).toEqual({ key: 'newPlace.sharing.site.onlyMe', ink: false });
    expect(line('onlyYours', 'everyone')).toEqual({ key: 'newPlace.sharing.site.everyone', ink: false });
    expect(line('onlyYours', 'everyone', true)).toEqual({ key: 'newPlace.sharing.site.trusted', ink: false });
  });

  test('a place not added: the short line, and Everyone is never the trusted line', () => {
    expect(line('notAdded', 'onlyMe')).toEqual({ key: 'newPlace.sharing.site.onlyMeShort', ink: false });
    expect(line('notAdded', 'everyone', true)).toEqual({ key: 'newPlace.sharing.site.everyone', ink: false });
    expect(line('notAdded', 'everyone', false)).toEqual({ key: 'newPlace.sharing.site.everyone', ink: false });
  });

  test.each<PlaceState>(['inReview', 'onlyYours', 'notAdded'])('%s: Everyone with no position needs one, in ink', (state) => {
    expect(line(state, 'everyone', false, false)).toEqual({ key: 'newPlace.sharing.needsPosition', ink: true });
  });

  test('a centre builds its own keys', () => {
    expect(
      sharingLine({ kind: 'center', mode: 'edit', state: 'inReview', choice: 'onlyMe', trusted: false, hasPosition: true, suspended: false }),
    ).toEqual({ key: 'newPlace.sharing.center.leaveReview', ink: false });
  });
});

describe('suggestLine, the Suggest page (#55)', () => {
  test.each(kinds)('%s: each choice says who sees the changes, in the place’s own words', (kind) => {
    expect(suggestLine(kind, 'everyone', false)).toEqual({ key: `suggest.sharing.${kind}.everyone`, ink: false });
    expect(suggestLine(kind, 'onlyMe', false)).toEqual({ key: `suggest.sharing.${kind}.onlyMe`, ink: false });
  });
});

describe('a suspended diver (#57)', () => {
  test.each(kinds)('%s: suspended ranks above needsPosition, in ink, whatever the mode, state or choice', (kind) => {
    for (const choice of ['everyone', 'onlyMe'] as const) {
      for (const hasPosition of [true, false]) {
        const base = { kind, choice, trusted: true, hasPosition, suspended: true };
        const expected = { key: 'newPlace.sharing.suspended', ink: true };
        expect(sharingLine({ ...base, mode: 'new', state: null })).toEqual(expected);
        expect(sharingLine({ ...base, mode: 'edit', state: 'inReview' })).toEqual(expected);
        expect(sharingLine({ ...base, mode: 'edit', state: 'onlyYours' })).toEqual(expected);
      }
    }
  });

  test.each(kinds)('%s: the Suggest page says the same in its own key', (kind) => {
    expect(suggestLine(kind, 'everyone', true)).toEqual({ key: 'suggest.sharing.suspended', ink: true });
    expect(suggestLine(kind, 'onlyMe', true)).toEqual({ key: 'suggest.sharing.suspended', ink: true });
  });

  test('a suspended diver can still save with Only me', () => {
    expect(canSave({ name: 'Lake', choice: 'onlyMe', hasPosition: false })).toBe(true);
  });
});

describe('canSave', () => {
  test('an empty or blank name never saves', () => {
    for (const choice of ['everyone', 'onlyMe', null] as const) {
      expect(canSave({ name: '', choice, hasPosition: true })).toBe(false);
      expect(canSave({ name: '   ', choice, hasPosition: true })).toBe(false);
    }
  });

  test('Everyone needs a position, Only me and a guest (no choice) the name alone', () => {
    expect(canSave({ name: 'Lake', choice: 'everyone', hasPosition: false })).toBe(false);
    expect(canSave({ name: 'Lake', choice: 'everyone', hasPosition: true })).toBe(true);
    expect(canSave({ name: 'Lake', choice: 'onlyMe', hasPosition: false })).toBe(true);
    expect(canSave({ name: 'Lake', choice: 'onlyMe', hasPosition: true })).toBe(true);
    expect(canSave({ name: 'Lake', choice: null, hasPosition: false })).toBe(true);
  });
});
