import { renderHook } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { setTextSize } from '../testing/textSize';
import { CHANGES, LARGE_TEXT, pressureSlotAt } from './largeText';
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
    expect(result.current.styles).toBe(makeStyles('light', true));
    expect(result.current.styles).not.toBe(makeStyles('light'));
  });

  it('is built once for each scheme, as the ordinary one is', () => {
    expect(makeStyles('dark', true)).toBe(makeStyles('dark', true));
    expect(makeStyles('dark', true)).not.toBe(makeStyles('light', true));
  });

  it('switches between iOS’s last ordinary size and its first accessibility size', () => {
    expect(LARGE_TEXT).toBeGreaterThan(1.353);
    expect(LARGE_TEXT).toBeLessThan(1.5);
  });
});

describe('a row at a large text size', () => {
  const sheet = makeStyles('dark', true) as unknown as Record<string, ViewStyle & TextStyle>;
  const plain = makeStyles('dark') as unknown as Record<string, ViewStyle & TextStyle>;
  const ROWS = ['formFieldRow', 'detailRow', 'siteFactRowLine', 'centerLinkRow', 'accountReadRow', 'formCylinderHead', 'statsCountryRow', 'pairingRow'];

  it.each(ROWS)('%s is a column: the label, then the value', (key) => {
    expect(plain[key]?.flexDirection).toBe('row');
    expect(sheet[key]?.flexDirection).toBe('column');
  });

  // In a column a `flex: 1` is a height: the value's line would close up to nothing.
  it('keeps no value that grows along the column', () => {
    for (const key of ['formFieldValue', 'formFieldEnd', 'pressurePair', 'siteFactValue', 'centerFactValue', 'centerFactFigure', 'factHiddenValue', 'infoLineNote']) {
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
    'tripDateRange', // #98's own rule
    'depthLegendLabel', 'depthValue', 'statsBandCount', // a scale, a list's own column, a chart
    'formGroupHint', 'formGroupHintCaption', // what a folded group holds, on its heading's line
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
    for (const fontScale of LARGE) {
      const { width, height } = pressureSlotAt(fontScale) as { width: number; height: number };
      expect(width).toBeGreaterThan(4 * MONO * 15 * fontScale + 3);
      expect(height).toBeGreaterThan(15 * 1.3 * fontScale + 3);
    }
  });
});

// A component that took the ordinary sheet would draw its row on one line at every size, and nothing else
// would say so: its own tests run at the ordinary one. A component handed its styles is only as right as
// whoever hands them, so the question goes up to every file that draws it.
describe('every component that draws a row', () => {
  const root = join(__dirname, '..');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
  const sources = new Map(files.map((file) => [file, readFileSync(join(root, file), 'utf8')]));
  const draws = (source: string) => Object.keys(CHANGES).some((key) => new RegExp(`\\bstyles\\.${key}\\b`).test(source));
  /** The files with the ordinary sheet that end up drawing one of `file`'s rows. */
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
