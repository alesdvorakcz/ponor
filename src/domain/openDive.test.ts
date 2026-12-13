import { chooseDive, keepChosen, shownDive, withoutDive } from './openDive';

/** The list as the screen draws it, newest first. */
const LIST = ['e', 'd', 'c', 'b', 'a'];

describe('the dive that stands open beside the list (#143)', () => {
  it('is the first row until one is pressed', () => {
    expect(shownDive(LIST, null)).toBe('e');
    expect(shownDive([], null)).toBeNull();
  });

  it('is the newest dive again as soon as a newer one arrives, when none was pressed', () => {
    expect(shownDive(['f', ...LIST], keepChosen(['f', ...LIST], null))).toBe('f');
  });

  it('is the one that was pressed, and a newer dive does not take the pane from a pressed one', () => {
    const chosen = keepChosen(['f', ...LIST], chooseDive(LIST, 'c'));
    expect(shownDive(['f', ...LIST], chosen)).toBe('c');
    // Its place moved down with it, which is what the rule below counts from.
    expect(chosen).toEqual({ id: 'c', at: 3, pressed: true });
  });

  // Deleted here or on another device: the row that moved up into its place.
  it.each([
    ['first', 'e', 'd'],
    ['middle', 'c', 'b'],
    ['last', 'a', 'b'],
  ])('gives way to its neighbour when the %s dive goes', (_where, gone, next) => {
    const left = LIST.filter((id) => id !== gone);
    const chosen = keepChosen(left, chooseDive(LIST, gone));
    expect(shownDive(left, chosen)).toBe(next);
    // Nobody pressed it, so a window that stops being wide shows the list and not this dive.
    expect(chosen?.pressed).toBe(false);
    // ...and it stays there: the next look at the same list is not a fresh start.
    expect(keepChosen(left, chosen)).toEqual(chosen);
  });

  it('is nothing once the last dive is gone', () => {
    expect(keepChosen([], chooseDive(['a'], 'a'))).toBeNull();
  });

  /**
   * The screen is told about a delete before the list is read again, and the deleted dive must not
   * stay open for that moment: its page would say *Dive not found*.
   */
  it('moves on at once when the open dive is deleted, pressed or not', () => {
    expect(shownDive(LIST, withoutDive(LIST, chooseDive(LIST, 'c'), 'c'))).toBe('b');
    expect(shownDive(LIST, withoutDive(LIST, null, 'e'))).toBe('d');
    expect(withoutDive(['a'], null, 'a')).toBeNull();
  });

  // Nobody had pressed the dive that went, so nobody has pressed the one standing in for it: it stands
  // there only until the list is read again (review of PR #172).
  it('is the newest dive again once the delete of one that opened by itself has been read', () => {
    const moved = withoutDive(LIST, null, 'e');
    // Still to be read: the same answer, however often the screen asks.
    expect(shownDive(LIST, keepChosen(LIST, moved))).toBe('d');
    expect(shownDive(LIST, keepChosen(LIST, keepChosen(LIST, moved)))).toBe('d');
    const left = LIST.slice(1);
    const read = keepChosen(left, keepChosen(LIST, moved));
    expect(read).toBeNull();
    expect(shownDive(['f', ...left], keepChosen(['f', ...left], read))).toBe('f');
  });

  it('and after two such deletes in a row', () => {
    const twice = withoutDive(LIST, keepChosen(LIST, withoutDive(LIST, null, 'e')), 'd');
    expect(shownDive(LIST, keepChosen(LIST, twice))).toBe('c');
    expect(keepChosen(['c', 'b', 'a'], twice)).toBeNull();
  });

  it('hands back the same object while nothing moved, so a render can compare', () => {
    const chosen = chooseDive(LIST, 'c');
    expect(keepChosen(LIST, chosen)).toBe(chosen);
  });
});
