import { renderHook } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { setTextSize } from '../testing/textSize';
import { fonts } from './fonts';
import { CONTENT_INSET, LARGE_TEXT } from './largeText';
import { makeStyles } from './styles';
import { useLargeText, useStyles } from './useStyles';

// The factors React Native gives iOS's text sizes, and Android's own steps.
const ORDINARY = [0.823, 0.882, 0.941, 1, 1.118, 1.235, 1.353, 0.85, 1.15, 1.3];
const LARGE = [1.786, 2.143, 2.643, 3.143, 3.571, 1.5, 1.8, 2];

describe('the sheet for the diver’s text size (#200)', () => {
  // Nothing may change at an ordinary size, and the same object is the one proof that covers every style.
  it.each(ORDINARY)('is the ordinary sheet itself at %s', async (fontScale) => {
    setTextSize(fontScale);
    const { result } = await renderHook(() => useStyles('dark'));
    expect(result.current).toBe(makeStyles('dark'));
  });

  it.each(LARGE)('is the large one at %s', async (fontScale) => {
    setTextSize(fontScale);
    const { result } = await renderHook(() => ({ styles: useStyles('light'), large: useLargeText() }));
    expect(result.current.large).toBe(true);
    expect(result.current.styles).toBe(makeStyles('light', fontScale));
    expect(result.current.styles).not.toBe(makeStyles('light'));
  });

  it('is built once for each scheme and size, as the ordinary one is for each scheme', () => {
    expect(makeStyles('dark', 2.143)).toBe(makeStyles('dark', 2.143));
    expect(makeStyles('dark', 2.143)).not.toBe(makeStyles('light', 2.143));
    expect(makeStyles('dark', 2.143)).not.toBe(makeStyles('dark', 3.571));
  });

  it('switches between iOS’s last ordinary size and its first accessibility size', () => {
    expect(LARGE_TEXT).toBeGreaterThan(1.353);
    expect(LARGE_TEXT).toBeLessThan(1.5);
  });
});

describe('a row at a large text size', () => {
  const sheet = makeStyles('dark', 3.571) as unknown as Record<string, ViewStyle & TextStyle>;
  const plain = makeStyles('dark') as unknown as Record<string, ViewStyle & TextStyle>;
  const ROWS = ['formFieldRow', 'detailRow', 'siteFactRowLine', 'centerLinkRow', 'accountReadRow', 'formCylinderHead', 'statsCountryRow', 'pairingRow'];
  const PARTS = ['dayStrip', 'detailHero', 'diveRowTop', 'tripHeader', 'statsTileRow', 'conditionTileRow', 'formGroupHeader', 'regionPill'];

  it.each([...ROWS, ...PARTS])('%s is a column: what stood side by side, one under the other', (key) => {
    expect(plain[key]?.flexDirection).toBe('row');
    expect(sheet[key]?.flexDirection).toBe('column');
  });

  // In a column a `flex: 1` is a height: the value's line would close up to nothing.
  it('keeps no value that grows along the column', () => {
    for (const key of ['formFieldValue', 'formFieldEnd', 'pressurePair', 'siteFactValue', 'centerFactValue', 'centerFactFigure', 'factHiddenValue', 'infoLineNote', 'statsTile', 'conditionTile', 'formTile', 'diveRowMain', 'diveSite', 'detailHeroMain', 'formGroupTitle', 'dayStripText']) {
      expect([key, plain[key]?.flex]).toEqual([key, 1]);
      expect([key, sheet[key]?.flex]).toEqual([key, 0]);
    }
  });

  it('leaves one line to a label that shares it with a mark or a control alone', () => {
    expect(plain.formFieldLine).toEqual(plain.formFieldRow);
    expect(sheet.formFieldLine?.flexDirection).toBe('row');
  });

  // A label that shares its line with a mark has to wrap before it pushes the mark off the screen.
  it('lets every label give way to the mark on its line', () => {
    for (const key of ['formFieldLabel', 'detailLabel', 'factLabel']) expect([key, sheet[key]?.flexShrink]).toEqual([key, 1]);
  });

  /** What ends at the right edge at every size, and why it is no row's value. */
  const STAYS_RIGHT = new Set([
    'adminNearDistance', 'adminNoteCount', // the admin area, a table in a browser
    'depthLegendLabel', 'statsBandCount', // a scale and a chart: their figures end at one line
    'formFieldInput', 'formFieldInputMono', // `formFieldInputLaid` is over them
    'formFieldCarriedCopy', 'formFieldPickerTextUnset', // drawn at ordinary sizes only; the second in a browser only
    'settingsLocationStatus', 'settingsLocationStatusUnread', 'settingsHelpAddress', // `settingsValueText` is over them
  ]);

  // A value set at the right edge is a decision. A new one either goes into `CHANGES` or is named above.
  it('sets every value at the leading edge', () => {
    const right = Object.keys(plain).filter((key) => StyleSheet.flatten(plain[key])?.textAlign === 'right');
    expect(right.length).toBeGreaterThan(20);
    expect(right.filter((key) => StyleSheet.flatten(sheet[key])?.textAlign === 'right' && !STAYS_RIGHT.has(key))).toEqual([]);
  });

  it('grows a pressure’s box with its figure, four of them wide', () => {
    const MONO = 0.6; // IBM Plex Mono's advance, of the font size
    for (const textSize of LARGE) {
      const { width, height } = makeStyles('dark', textSize).pressureSlot as { width: number; height: number };
      expect(width).toBeGreaterThan(4 * MONO * 15 * textSize + 3);
      expect(height).toBeGreaterThan(15 * 1.3 * textSize + 3);
    }
  });
});

// #261: at the largest size a title broke *certification*, and the header of a dive's page put its ⋯ off
// the screen in Czech. Their letters stop where the longest of those words fits a 375 pt screen.
describe('two rows #43 added', () => {
  // Two digits of Plex Mono are 1.2 letters wide, and the narrowest phone is 320.
  it('gives a month of *Water by month* room for its figure, at iOS’s largest size', () => {
    const large = makeStyles('light', 3.571);
    expect((large.waterMonthCells as ViewStyle).flexWrap).toBe('wrap');
    expect(Math.floor(100 / Number.parseFloat(String((large.waterMonthCell as ViewStyle).width)))).toBe(6);
    expect((320 - 2 * CONTENT_INSET) / 6).toBeGreaterThan(38 * 1.2);
  });

  it('puts *Unblock* under the diver it is about', () => {
    expect(makeStyles('light', 3.12).blockedRow.flexDirection).toBe('column');
  });
});

describe('letters that stop growing', () => {
  const plain = makeStyles('light') as unknown as Record<string, TextStyle>;
  const onScreen = (key: string, textSize: number) => ((makeStyles('light', textSize) as unknown as Record<string, TextStyle>)[key]?.fontSize ?? 0) * textSize;
  const titles = Object.keys(plain).filter((key) => (plain[key]?.fontSize ?? 0) >= 20 && [fonts['sans-semibold'], fonts['sans-bold']].includes(plain[key]?.fontFamily as never));

  it('holds every title to 52, and the line it stands on with it', () => {
    expect(titles.length).toBeGreaterThan(8);
    for (const key of titles) for (const textSize of LARGE) expect([key, textSize, onScreen(key, textSize) <= 52.001]).toEqual([key, textSize, true]);
    const { fontSize, lineHeight } = makeStyles('light', 3.571).detailHeroSite as { fontSize: number; lineHeight: number };
    expect(lineHeight / fontSize).toBeCloseTo((plain.detailHeroSite!.lineHeight as number) / plain.detailHeroSite!.fontSize!);
  });

  it('never makes a letter smaller than it was at a smaller text size', () => {
    const held = [...titles, 'actionLabel', 'secondaryActionLabel', 'keyboardBarDoneLabel', 'detailActionLabel', 'detailBackLabel', 'formBackLabel', 'depthValueHero', 'mapSheetTitle', 'mapPickCardName', 'railRowLabel', 'confirmSheetActionLabel'];
    const sizes = [1, 1.353, ...LARGE].sort((a, b) => a - b);
    for (const key of held) {
      const seen = sizes.map((textSize) => onScreen(key, textSize));
      expect([key, seen.every((size, at) => at === 0 || size >= seen[at - 1]! - 0.001)]).toEqual([key, true]);
    }
  });

  it('holds a page’s header, its button and the bar over the keys', () => {
    for (const [key, most] of [['detailBackLabel', 28], ['detailActionLabel', 28], ['formBackLabel', 28], ['railRowLabel', 28], ['pictureMissingText', 28], ['mapSheetTitle', 40], ['mapPickCardName', 40], ['actionLabel', 46], ['confirmSheetActionLabel', 46], ['placeStateCardButtonLabel', 46], ['keyboardBarDoneLabel', 32]] as const) {
      expect([key, Math.round(onScreen(key, 3.571) * 100) / 100]).toEqual([key, most]);
    }
  });

  it('lets what is read grow in full', () => {
    for (const key of ['formFieldInput', 'detailValue', 'detailNotes', 'diveSite', 'formTileText', 'statsTileFigure']) {
      expect([key, onScreen(key, 3.571)]).toEqual([key, plain[key]!.fontSize! * 3.571]);
    }
  });
});

it('puts the summary lines on the page’s own column', () => {
  expect(CONTENT_INSET).toBe(makeStyles('dark').formField.paddingHorizontal);
});

// A component that took the ordinary sheet would draw its row on one line at every size, and nothing else
// would say so: its own tests run at the ordinary one. A component handed its styles is only as right as
// whoever hands them, so the question goes up to every file that draws it.
describe('every component that draws what the large sheet changes', () => {
  const root = join(__dirname, '..');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
  const sources = new Map(files.map((file) => [file, readFileSync(join(root, file), 'utf8')]));
  const [plain, large] = [makeStyles('dark'), makeStyles('dark', 3.571)];
  const changed = new Set(Object.keys(plain).filter((key) => plain[key as keyof typeof plain] !== large[key as keyof typeof large]));
  const draws = (source: string) => [...source.matchAll(/\bstyles\.(\w+)/g)].some(([, key]) => changed.has(key!));
  /** The files with the ordinary sheet that end up drawing one of `file`'s parts. */
  const ordinary = (file: string, seen = new Set<string>()): string[] => {
    if (seen.has(file)) return [];
    seen.add(file);
    const source = sources.get(file)!;
    if (/\bmakeStyles\(/.test(source)) return [file];
    if (/\buseStyles\(/.test(source)) return [];
    const from = new RegExp(`from '[./\\w-]*/${basename(file, '.tsx')}'`);
    return files.filter((other) => from.test(sources.get(other)!) && /\bstyles=\{/.test(sources.get(other)!)).flatMap((other) => ordinary(other, seen));
  };

  it('gets the sheet for the diver’s text size, its own or the one it is handed', () => {
    const rows = files.filter((file) => draws(sources.get(file)!));
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.flatMap((file) => ordinary(file).map((at) => `${file} in ${at}`))).toEqual([]);
  });

  // Some take their styles from outside, or the climb above would check nothing.
  it('asks the callers of the ones that are handed theirs', () => {
    const handed = files.filter((file) => draws(sources.get(file)!) && !/\b(use|make)Styles\(/.test(sources.get(file)!));
    expect(handed).toEqual(expect.arrayContaining(['components/AccountParts.tsx', 'components/site/FactRow.tsx', 'screens/AddProfileGas.tsx']));
  });
});
