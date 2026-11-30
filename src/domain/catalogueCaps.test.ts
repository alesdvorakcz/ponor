import {
  ALT_NAMES_MAX,
  capText,
  capTextSet,
  DESCRIPTION_CAP,
  ONE_LINE_CAP,
  SET_CAPS,
  SET_ITEMS_MAX,
  TEXT_CAPS,
  VOCABULARY_CAP,
} from './catalogueCaps';

const codePoints = (text: string) => Array.from(text).length;

describe('the caps (#59)', () => {
  it('holds the numbers the owner chose', () => {
    expect([ONE_LINE_CAP, DESCRIPTION_CAP, ALT_NAMES_MAX, VOCABULARY_CAP, SET_ITEMS_MAX]).toEqual([255, 2000, 10, 40, 20]);
    expect(TEXT_CAPS.dive_sites.description).toBe(2000);
    expect(TEXT_CAPS.dive_centers.website).toBe(255);
    expect(SET_CAPS.dive_sites.alt_names).toEqual({ items: 10, each: 255 });
    expect(SET_CAPS.dive_centers.agencies).toEqual({ items: 20, each: 40 });
  });
});

describe('capText', () => {
  it('returns a value within its cap unchanged, spaces and all', () => {
    expect(capText('Lom Leštinka', 255)).toBe('Lom Leštinka');
    expect(capText('  Kamena vrata  ', 255)).toBe('  Kamena vrata  ');
  });

  it('keeps the first cap characters of a longer value, without trimming', () => {
    expect(codePoints(capText('x'.repeat(300), 255))).toBe(255);
    expect(capText('  a  ', 1)).toBe(' ');
  });

  it('counts an emoji as one character, as Postgres does', () => {
    expect(capText('ab😀c', 3)).toBe('ab😀');
  });

  it('never cuts an emoji in half', () => {
    // A lone high surrogate is refused by Postgres' jsonb, which would fail the diver's push forever.
    expect(capText('ab😀', 2)).toBe('ab');
  });

  it('replaces a lone surrogate the keyboard or a paste left behind', () => {
    expect(capText('a\uD83Db', 10)).toBe('a�b');
    expect(capText('a\uDE00b', 10)).toBe('a�b');
  });
});

describe('capTextSet', () => {
  it('keeps the first items, in order, each cut to its cap', () => {
    const twelve = Array.from({ length: 12 }, (_, index) => `n${index}`);
    expect(capTextSet(twelve, 10, 255)).toEqual(twelve.slice(0, 10));
    expect(capTextSet(['abc', 'de'], 20, 2)).toEqual(['ab', 'de']);
  });
});
