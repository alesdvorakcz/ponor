import { render, type RenderResult } from '@testing-library/react-native';

import { fonts } from '../theme/fonts';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { TripHeader } from './TripHeader';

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
// simulator at the largest text size, where the date alone filled the row and a name beside it broke
// letter by letter (#98).
it('lets the dates go under the name when the row has no room for both', () => {
  const { tripHeader, tripTitle, tripDateRange } = makeStyles('dark');

  expect(tripHeader).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  // Not the name's own width: a long name beside a short date wraps where it stands, as before.
  expect(tripTitle).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 104 });
  // At the trailing edge on a line of their own too, and wrapping when even that is too short.
  expect(tripDateRange).toMatchObject({ flexShrink: 1, marginLeft: 'auto', textAlign: 'right' });
});
