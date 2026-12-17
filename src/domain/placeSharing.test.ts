import { asksForPosition, canSave, sharingLine, suggestLine, type SharingChoice } from './placeSharing';
import { type PlaceKind } from './placePicker';
import { type PlaceState } from './placeState';

const kinds: PlaceKind[] = ['site', 'center'];

describe('sharingLine, a new place', () => {
  const line = (kind: PlaceKind, choice: SharingChoice, trusted: boolean) =>
    sharingLine({ kind, mode: 'new', state: null, choice, trusted, suspended: false });

  test.each(kinds)('%s: the caption table, row by row', (kind) => {
    expect(line(kind, 'everyone', false)).toEqual({ key: `newPlace.sharing.${kind}.everyone`, ink: false });
    expect(line(kind, 'everyone', true)).toEqual({ key: `newPlace.sharing.${kind}.trusted`, ink: false });
    expect(line(kind, 'onlyMe', false)).toEqual({ key: `newPlace.sharing.${kind}.onlyMe`, ink: false });
    expect(line(kind, 'onlyMe', true)).toEqual({ key: `newPlace.sharing.${kind}.onlyMe`, ink: false });
  });
});

describe('sharingLine, an edit', () => {
  const line = (state: PlaceState, choice: SharingChoice, trusted = false) =>
    sharingLine({ kind: 'site', mode: 'edit', state, choice, trusted, suspended: false });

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

  test('a centre builds its own keys', () => {
    expect(
      sharingLine({ kind: 'center', mode: 'edit', state: 'inReview', choice: 'onlyMe', trusted: false, suspended: false }),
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
  test.each(kinds)('%s: suspended ranks above every other line, in ink, whatever the mode, state or choice', (kind) => {
    for (const choice of ['everyone', 'onlyMe'] as const) {
      const base = { kind, choice, trusted: true, suspended: true };
      const expected = { key: 'newPlace.sharing.suspended', ink: true };
      expect(sharingLine({ ...base, mode: 'new', state: null })).toEqual(expected);
      expect(sharingLine({ ...base, mode: 'edit', state: 'inReview' })).toEqual(expected);
      expect(sharingLine({ ...base, mode: 'edit', state: 'onlyYours' })).toEqual(expected);
    }
  });

  test.each(kinds)('%s: the Suggest page says the same in its own key', (kind) => {
    expect(suggestLine(kind, 'everyone', true)).toEqual({ key: 'suggest.sharing.suspended', ink: true });
    expect(suggestLine(kind, 'onlyMe', true)).toEqual({ key: 'suggest.sharing.suspended', ink: true });
  });
});

describe('canSave (#162: the name alone)', () => {
  test('an empty or blank name never saves', () => {
    expect(canSave('')).toBe(false);
    expect(canSave('  ')).toBe(false);
  });

  test('a name saves, whoever sees it and whether or not there is a position', () => {
    expect(canSave('Kut')).toBe(true);
  });
});

describe('asksForPosition (#162)', () => {
  // Save asks instead of being quiet (the owner's call, replacing #54's rule): exactly when the chips
  // say *Everyone* and the page holds no position. A guest has no chips (`null`).
  test.each<[SharingChoice | null, boolean, boolean]>([
    [null, false, false],
    [null, true, false],
    ['onlyMe', false, false],
    ['onlyMe', true, false],
    ['everyone', true, false],
    ['everyone', false, true],
  ])('sharing %s, a position %s: asks %s', (sharing, hasPosition, asks) => {
    expect(asksForPosition(sharing, hasPosition)).toBe(asks);
  });
});
