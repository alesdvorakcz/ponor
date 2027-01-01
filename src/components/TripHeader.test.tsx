import { render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet, type TextStyle, useWindowDimensions, type ViewStyle } from 'react-native';

import { fonts } from '../theme/fonts';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { TripHeader } from './TripHeader';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
const atTextSize = (fontScale: number) =>
  (useWindowDimensions as jest.Mock).mockReturnValue({ width: 402, height: 874, scale: 3, fontScale });
beforeEach(() => atTextSize(1));

// Same adaptation the other component tests in this directory note: `render` wraps its own
// `act()` and is async, and `root` is a test-renderer `TestInstance` exposing
// `queryAll(predicate)` rather than `findAllByType`.
function textNodesOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
}

function nodeReading(t: RenderResult, s: string) {
  return textNodesOf(t).find((n) => String(n.children[0] ?? '') === s);
}

function flatStyle(node: { props: { style?: unknown } } | undefined) {
  return [node?.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
}

function colorOf(node: { props: { style?: unknown } } | undefined): unknown {
  return flatStyle(node).reduce((acc: unknown, s) => s.color ?? acc, undefined);
}

// A trip is an archive heading: uppercase, tracked and MUTED, with its date range trailing in
// mono (DESIGN.md §0.6's "Trip header" row). It is the only kind of section the list has since
// #40 removed "Up next".
it('sets a trip’s own title in muted ink, with its date range trailing', async () => {
  const t = await render(<TripHeader title="Blue Hole" trailing="16–18 Aug 2026" scheme="dark" />);
  expect(colorOf(nodeReading(t, 'Blue Hole'))).toBe(themeFor('dark').fgMuted);
  const range = nodeReading(t, '16–18 Aug 2026');
  expect(range).toBeDefined();
  expect(flatStyle(range).some((s) => s.fontFamily === fonts.mono)).toBe(true);
});

// A header handed
// nothing for its trailing slot still renders no empty pill there — the reason this
// component omitted it in the first place.
it('omits the trailing slot entirely when there is nothing to put in it', async () => {
  const t = await render(<TripHeader title="Blue Hole" trailing="" scheme="dark" />);
  expect(textNodesOf(t)).toHaveLength(1);
});

// Every colour traces back to makeStyles(scheme), never a literal — proven by scheme, the
// same way DayStrip.test.tsx proves it: rendering light must change the ink.
it('recolours for the light scheme rather than carrying a fixed colour', async () => {
  const t = await render(<TripHeader title="Blue Hole" trailing="1 dive" scheme="light" />);
  expect(colorOf(nodeReading(t, 'Blue Hole'))).toBe(themeFor('light').fgMuted);
  expect(colorOf(nodeReading(t, 'Blue Hole'))).not.toBe(themeFor('dark').fgMuted);
});

// Layout is Yoga's, which Jest does not run, so this holds the values that decide it. Seen on the
// simulator at the largest text size, where a single date left the name so little of the row that it
// broke letter by letter (#98).
it('lets the dates go under the name when the row has no room for both', () => {
  const { tripHeader, tripTitle, tripDateRange } = makeStyles('dark');

  expect(tripHeader).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 });
  // Not the name's own width: a long name beside a short date wraps where it stands, as before.
  expect(tripTitle).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 130 });
  // At the trailing edge on a line of their own too, and wrapping when even that is too short.
  expect(tripDateRange).toMatchObject({ flexShrink: 1, marginLeft: 'auto', textAlign: 'right' });
});

// A width that stays put holds fewer letters the larger the text, and the name broke in the middle of a
// word again beside a short date.
it('keeps more of the row for the name the larger the text is', async () => {
  const leastWidth = async () => {
    const t = await render(<TripHeader title="Reef Divers" trailing="1 May 2026" scheme="dark" />);
    return flatStyle(nodeReading(t, 'Reef Divers')).reduce((acc: unknown, s) => s.flexBasis ?? acc, undefined);
  };
  expect(await leastWidth()).toBe(130);
  atTextSize(1.353);
  expect(await leastWidth()).toBeCloseTo(175.89);
});

// #261: there is no row to share at a large text size. The dates stand under the name at its own edge, as
// every value stands under its label (#200).
it('puts the dates under the name at the leading edge at a large text size', async () => {
  atTextSize(3.571);
  const t = await render(<TripHeader title="Reef Divers" trailing="1 May 2026" scheme="dark" />);
  const styleOf = (words: string) => StyleSheet.flatten(nodeReading(t, words)?.props.style as never) as TextStyle;
  expect((StyleSheet.flatten(nodeReading(t, 'Reef Divers')?.parent?.props.style as never) as ViewStyle).flexDirection).toBe('column');
  expect(styleOf('Reef Divers')).toMatchObject({ flexGrow: 0, flexBasis: 'auto' });
  expect(styleOf('1 May 2026')).toMatchObject({ textAlign: 'left', marginLeft: 0 });
});
