import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { dive } from '../domain/diveFixture';
import { sparklinePoints, SPARK_BUCKETS } from '../domain/profile';
import { formatDuration, formatTimeRange } from '../format/display';
import { setActiveLanguage } from '../i18n';
import { setTextSize } from '../testing/textSize';
import { depthColor } from '../theme/depth';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { heldStyleOf } from '../testing/pressableStyleOf';
import { fixtureSeries } from '../testing/suuntoFixture';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { DiveRow } from './DiveRow';

// Task 6 review, Finding 0: `DiveRow`'s `points` prop is already-downsampled sparkline
// points, not the raw series `fixtureSeries()` returns — the same call `toDiveSampleShapes`
// (db/diveSamples.ts) now makes at the map-building step, run here so this file's own FIXTURE
// matches what a real row is actually handed.
const FIXTURE = sparklinePoints(fixtureSeries(), SPARK_BUCKETS);

// Adapted from the brief's react-test-renderer-shaped example to the API the installed
// @testing-library/react-native@14 actually exposes:
//   - `render` is async (it wraps its own `act()`) and returns `{ root, ... }` where
//     `root` is a `test-renderer` `TestInstance`, not a classic react-test-renderer one.
//   - That `TestInstance` has `queryAll(predicate)`, not `findAllByType`/`findByType`.
//   - Its tree holds host elements only. `Pressable` is a composite component and never
//     appears as a node — `root` for a `<Pressable>...</Pressable>` render is the `View`
//     Pressable renders internally, with responder props merged in but no literal
//     `onPress` prop to call directly. `fireEvent.press(root)` is the supported way to
//     trigger it; it walks the fiber tree to find the handler.
// The assertions below are unchanged from the brief.

function textNodesOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
}

function textIn(t: RenderResult): string[] {
  return textNodesOf(t)
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

// M1c closing fixes, Important #1 — the worst finding in the whole-branch review, and it
// indicts every "tested rather than hoped" claim this codebase has made about §0.4 since
// M1b. The old version of the test below searched for `n.type === 'Svg'`: react-native-svg
// is not a dependency (nothing in package.json needs it) and the literal string 'Svg'
// appears nowhere under src/ except that predicate and DiveDetailScreen.test.tsx's twin, so
// the query always returned `[]` regardless of what DiveRow actually rendered. Proven
// directly: adding a five-bar sparkline to this row (a `View` per bar, background-coloured
// — nothing to do with `Svg`) left that assertion passing.
//
// §0.4's real property is "this row renders no graphical element", not "no element happens
// to be named Svg" — the guard has to describe what a graphic would actually look like in
// this codebase, not one exact node type that happens not to exist yet. Two realistic
// shapes, checked independently: (1) an element whose own type NAME says what it draws — an
// SVG primitive if react-native-svg is ever added (Svg/Path/Circle/Rect/...), an Image used
// as a rendered sprite, or a component simply named for the thing it draws (Chart,
// Sparkline, Profile); (2) a `View` styled with anything that didn't come from this file's
// own `makeStyles(scheme)` — a bar or fill built from an ad hoc literal, exactly the shape a
// dropped-in chart component would bring, since it would carry its own styling rather than
// reuse DiveRow's. `known` is every value `makeStyles` actually hands out, not a hand-picked
// subset, so this can't go stale as DiveRow's own styling evolves — only a style DiveRow was
// never given trips it.
//
// It lives in `src/testing/unexpectedGraphics.ts` now rather than here. Five files carried
// this same copy and all five shared a second defect the account above did not reach: the
// check read `!style.some(known.includes)`, so one known style excused every literal beside
// it — `[styles.diveRowTop, { backgroundColor: '#f00' }]` passed, which is exactly how a
// dropped-in chart's own styling would arrive, and is the only shape anyone writes.

it('shows the dive number, site and depth', async () => {
  const t = await render(
    <DiveRow dive={dive({ siteName: 'Blue Hole', maxDepthM: 32.4 })} number={248} scheme="dark" units="metric" onPress={() => {}} />,
  );
  // `.join('')`, not `.join(' ')`: DepthValue (this task) now splits "32.4 m" across two
  // sibling Text nodes — the value and a nested, quieter unit — so the two arrive here as
  // separate array entries, "32.4" then " m" (the unit carries its own leading space, the
  // way RN renders adjacent Text with no separator of its own). `join(' ')` would insert a
  // second space that nothing on screen actually shows ("32.4  m") and break the
  // `toContain` below; `join('')` reconstructs exactly what's rendered, since sibling Text
  // nodes never gain a space RN didn't put there.
  const text = textIn(t).join('');
  expect(text).toContain('248');
  expect(text).toContain('Blue Hole');
  expect(text).toContain('32.4 m');
});

// Review task 7, Important #4: this row is the only route into a dive, and a Pressable
// carries no accessibilityRole on its own — a screen reader user heard the number, site
// and depth as three disconnected text fragments and was never told the row was
// actionable at all.
it('announces itself as a button, with a label composed from number, site and depth', async () => {
  const t = await render(
    <DiveRow dive={dive({ siteName: 'Blue Hole', maxDepthM: 32.4 })} number={248} scheme="dark" units="metric" onPress={() => {}} />,
  );
  // DiveRow's own top-level element IS the Pressable's rendered host view here (this file's
  // own top comment) — read its props directly, the same way the "passes the dive id to
  // onPress" test below fires directly on `t.root` rather than searching for it.
  if (!t.root) throw new Error('DiveRow did not render a root element');
  expect(t.root.props.accessibilityRole).toBe('button');
  // The date joined this composition in M3n, when the row stopped withholding it from
  // logged dives — see `datedByContext`. Asserted here rather than in a test of its own so the
  // label's full default shape is pinned in one place.
  expect(t.root.props.accessibilityLabel).toBe('Dive 248, Blue Hole, 32.4 m, 16 Aug 2026');
});

// The row's own half of item 5's one rule (`diveSiteLabel`, format/display.ts). Untested
// until now, on either side, which is how the row and the detail screen came to disagree:
// the row named an unsited dive "Unnamed site" while its own detail page rendered no title
// at all. Both call sites now read the same function, and both files pin the same two
// answers for the same two dives — so a change to one that broke the other could not pass.
it('falls back to the dive centre when no site name was recorded', async () => {
  const t = await render(
    <DiveRow dive={dive({ siteName: null, centerName: 'Aqua' })} number={7} scheme="dark" units="metric" onPress={() => {}} />,
  );
  expect(textIn(t)).toContain('Aqua');
});

// The case the two tests around this one cannot see: `diveSiteLabel` is `siteName ??
// centerName ?? 'Unnamed site'`, and its PRECEDENCE was pinned only in display.test.ts. No
// fixture anywhere set both fields, so this call site accepted a centre-first inline copy —
// a row that named every dive after the shop rather than the place, on every trip where both
// are recorded, which is the ordinary case for a diver who books through a centre.
it('names the site, not the centre, when the dive records both', async () => {
  const t = await render(
    <DiveRow dive={dive({ siteName: 'Blue Hole', centerName: 'Aqua' })} number={7} scheme="dark" units="metric" onPress={() => {}} datedByContext />,
  );
  expect(textIn(t)).toContain('Blue Hole');
  expect(textIn(t)).not.toContain('Aqua');
  // The announced label is composed from the same string (`accessibilityLabelFor`), so a
  // row that got this right on screen and wrong in the label would be caught here too.
  expect(t.root?.props?.accessibilityLabel).toBe('Dive 7, Blue Hole');
});

it('names a dive with neither a site nor a centre, rather than leaving a blank line', async () => {
  const t = await render(
    <DiveRow dive={dive({ siteName: null, centerName: null })} number={7} scheme="dark" units="metric" onPress={() => {}} />,
  );
  expect(textIn(t)).toContain('Unnamed site');
});

// M1c closing fixes, Important #3: `depth` here used to come from `formatDepth(...)`
// alone, which returned a string for a negative reading even though the row's own visible
// `<DepthValue />` (gated by `depthColorOrNull`) drew nothing for the same value — so a
// screen reader announced a depth this row never actually showed. `formatDepth` now
// refuses a negative depth the same way `depthColorOrNull` always has (format/display.ts's
// formatDepthParts is the one owner both defer to), so the label omits it exactly like any
// other unrecorded field, rather than naming a number nobody can see on screen.
it('omits a negative depth from the label, since the row never actually draws one', async () => {
  const t = await render(
    <DiveRow dive={dive({ siteName: 'Blue Hole', maxDepthM: -5 })} number={3} scheme="dark" units="metric" onPress={() => {}} datedByContext />,
  );
  if (!t.root) throw new Error('DiveRow did not render a root element');
  expect(t.root.props.accessibilityLabel).toBe('Dive 3, Blue Hole');
  expect(t.root.props.accessibilityLabel).not.toContain('-5');
  const text = textIn(t).join(' ');
  expect(text).not.toContain('-5');
});

it('colours the depth by its band, not by the theme', async () => {
  const t = await render(
    <DiveRow dive={dive({ maxDepthM: 32.4 })} number={1} scheme="dark" units="metric" onPress={() => {}} />,
  );
  const depthNode = textNodesOf(t).find((n) => String(n.children[0]).includes('32.4'));
  expect(depthNode).toBeDefined();
  expect(depthNode?.props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ color: depthColor(32.4, 'dark') })]),
  );
});

it('renders a dive with nothing but a date, without placeholders or a crash', async () => {
  const t = await render(
    <DiveRow dive={dive({ date: '2026-08-16' })} number={1} scheme="dark" units="metric" onPress={() => {}} />,
  );
  const text = textIn(t).join(' ');
  expect(text).not.toContain('null');
  expect(text).not.toContain('NaN');
  expect(text).not.toContain('undefined');
});

// Task 6 review, Finding 3: this used to state a global truth ("because no dive has a sample
// series") that Task 6 itself removed — plenty of dives do now. What this test actually pins
// is narrower and still true: THIS dive was given no `points` prop, so it must draw no stray
// graphic of its own, whatever other dives elsewhere may have.
it('draws no graphic for a dive that was given no series of its own', async () => {
  // `rating: 4` on top of `maxDepthM` so this render also exercises RatingDots' own
  // `View`s (§0.6's drawn marks, task 7) — proving the whitelist above recognises every
  // legitimate View this row can produce, not just the ones a depth-only fixture reaches.
  const t = await render(
    <DiveRow dive={dive({ maxDepthM: 32.4, rating: 4 })} number={1} scheme="dark" units="metric" onPress={() => {}} />,
  );
  expect(unexpectedGraphics(t, 'dark')).toHaveLength(0);
});

// ---------------------------------------------------------------------------------------
// Task 6: the row sparkline
// ---------------------------------------------------------------------------------------

it('shows a sparkline only for a dive that has a series', async () => {
  const withSamples = await render(
    <DiveRow dive={dive({ id: 'a' })} points={FIXTURE} number={1} scheme="light" units="metric" onPress={() => {}} />,
  );
  if (!withSamples.root) throw new Error('DiveRow did not render a root element');
  expect(withSamples.root.queryAll((n) => n.type === 'RNSVGPath').length).toBeGreaterThan(0);

  const without = await render(
    <DiveRow dive={dive({ id: 'b' })} number={1} scheme="light" units="metric" onPress={() => {}} />,
  );
  if (!without.root) throw new Error('DiveRow did not render a root element');
  expect(without.root.queryAll((n) => n.type === 'RNSVGPath')).toHaveLength(0);
});

// The global constraint this task is built on: a real series adds a shape beside the row's
// existing metadata, and touches nothing else. Same assertion shape as "colours the depth by
// its band, not by the theme" above, with a series on top of it this time.
it('leaves the depth value and its colour untouched by a sample series', async () => {
  const t = await render(
    <DiveRow dive={dive({ maxDepthM: 32.4 })} points={FIXTURE} number={1} scheme="dark" units="metric" onPress={() => {}} />,
  );
  const depthNode = textNodesOf(t).find((n) => String(n.children[0]).includes('32.4'));
  expect(depthNode).toBeDefined();
  expect(depthNode?.props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ color: depthColor(32.4, 'dark') })]),
  );
});

// Task 6's own ruling: a 40-point downsampled curve cannot be spoken usefully, and this row's
// own accessibility label (`accessibilityLabelFor` above) is already composed from
// `formatDepth`'s output so a reader can never announce a depth the screen contradicts. A
// second spoken description of the same dive would work against that rather than add to it —
// `ProfileSparkline.test.tsx` pins the rule directly; this is the integration, through the row.
it('hides the sparkline from a screen reader, so it does not speak a second description of the dive', async () => {
  const t = await render(
    <DiveRow dive={dive({ id: 'a' })} points={FIXTURE} number={1} scheme="dark" units="metric" onPress={() => {}} />,
  );
  if (!t.root) throw new Error('DiveRow did not render a root element');
  expect(t.root.queryAll((n) => n.props?.accessible === false).length).toBeGreaterThan(0);
});

// The one real gap the row's own `hasMeta` gate leaves (DiveRow.tsx's docblock on `samples`):
// a dive whose only metadata is the date, hidden here by `datedByContext`, with no time,
// duration or rating recorded either. Pinned so a later change to that gate cannot silently
// drop the shape for a dive that has nothing else to show it beside.
it('still shows the sparkline when a series is the only metadata the row has', async () => {
  const t = await render(
    <DiveRow
      dive={dive({ id: 'a', timeIn: null, durationMin: null, rating: null })}
      points={FIXTURE}
      number={1}
      scheme="light"
      units="metric"
      onPress={() => {}}
      datedByContext
    />,
  );
  if (!t.root) throw new Error('DiveRow did not render a root element');
  expect(t.root.queryAll((n) => n.type === 'RNSVGPath').length).toBeGreaterThan(0);
});

// Task 6 review, Finding 3 (fix round 2): `points` is public and optional, so a caller besides
// `toDiveSampleShapes` (db/diveSamples.ts) can hand this row something too short for
// `ProfileSparkline` to draw — a single point, here. `showBottomRow` used to test only
// `points !== undefined`, which this array satisfies, so the row reserved `diveRowBottom` —
// and the `gap: 6` `diveRow` spends reaching it — for a shape that could never appear there.
// Same metadata suppression as "still shows the sparkline..." above, so nothing else is left
// to justify a bottom row on its own.
it('reserves no bottom row for a points array too short to draw', async () => {
  const styles = makeStyles('light');
  const t = await render(
    <DiveRow
      dive={dive({ id: 'a', timeIn: null, durationMin: null, rating: null })}
      points={[{ t: 0, v: 10 }]}
      number={1}
      scheme="light"
      units="metric"
      onPress={() => {}}
      datedByContext
    />,
  );
  if (!t.root) throw new Error('DiveRow did not render a root element');
  expect(
    t.root.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.diveRowBottom)),
  ).toHaveLength(0);
});

// Whole-branch review, Important #2: `diveSparkline` was `flex: 1`, which is `flexBasis: 0` plus
// `flexGrow` — the shape gets only the row's SURPLUS space. On a fully-logged, rated dive opened from
// Search, the map sheet, Dive site or Dive centre (none of which pass `datedByContext`, so the date
// chip is there too) a 320 pt phone had no surplus while the line held the time range (#10), and has
// little now: the shape rendered 0 pt wide and Yoga re-measured the chip against what was left,
// wrapping it onto a second line. That is the same "the row's height must not change" guarantee
// `diveChip`'s own `lineHeight` was pinned for, broken by a second mechanism.
//
// The fix is the pairing `profileReadout` already uses one card over: a floor the shape cannot
// be squeezed below, and text that gives way instead — capped, since shrinking a `Text` with
// nowhere to grow wraps rather than truncates, which is the wrap this is trying to prevent.
// Pinned on the sheet and on the rendered props together, exactly as `DepthProfile.test.tsx`'s
// own readout-overflow test does, because either half alone leaves the row able to grow.
it('keeps the sparkline a shape and the chips one line, on a row with no space to spare', async () => {
  const styles = makeStyles('light');
  const t = await render(
    <DiveRow
      dive={dive({ timeIn: '09:15', durationMin: 46, rating: 5, maxDepthM: 24.33 })}
      points={FIXTURE}
      number={1}
      scheme="light"
      units="metric"
      onPress={() => {}}
    />,
  );
  // A basis rather than a width: the shape still takes the whole of what a sparse row has left
  // (`flexGrow`), and simply cannot be taken below this on a full one (`flexShrink: 0`).
  expect(styles.diveSparkline.flexGrow).toBe(1);
  expect(styles.diveSparkline.flexShrink).toBe(0);
  expect(styles.diveSparkline.flexBasis).toBeGreaterThan(0);
  // The half that has to give way instead, and the cap that makes giving way a truncation.
  expect(styles.diveChip.flexShrink).toBe(1);
  const chips = textNodesOf(t).filter((n) => [n.props.style].flat(3).includes(styles.diveChip));
  // The date, time and duration joined into one chip, plus the middot before the rating dots.
  expect(chips).toHaveLength(2);
  for (const chip of chips) expect(chip.props.numberOfLines).toBe(1);
});

// #10, measured: a row that states its own date, with a rating and a profile, needed 393 to 414 pt for
// its line, and on a narrower phone cut the duration, in the middle of the figure (`4…`). The time out
// is the time in and the duration said again, so it is what such a row leaves out.
it('gives the time in alone beside a date, and the time range where the day is already stated', async () => {
  const d = dive({ timeIn: '09:15', durationMin: 46 });
  const row = (datedByContext: boolean) => (
    <DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} datedByContext={datedByContext} />
  );
  expect(textIn(await render(row(false)))).toContain('16 Aug 2026 · 09:15 · 46 min');
  expect(textIn(await render(row(true)))).toContain('09:15 – 10:01 · 46 min');
});

it('passes the dive id to onPress', async () => {
  const onPress = jest.fn();
  const d = dive({ id: 'abc' });
  const t = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={onPress} />);
  if (!t.root) throw new Error('DiveRow did not render a root element');
  await fireEvent.press(t.root);
  expect(onPress).toHaveBeenCalledWith('abc');
});

// DESIGN.md §0.6: depth is the anchor of a dive row — the value that actually differs
// dive to dive, set larger than everything else so a column of dives reads as a column
// of aligned, colour-coded numbers rather than every element competing at one size.
it('sets the depth larger than the site name, so the row has an anchor', async () => {
  const d = dive({ siteName: 'Blue Hole', maxDepthM: 32.4 });
  const t = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  const sizeOf = (s: string) => {
    const node = textNodesOf(t).find((n) => String(n.children[0] ?? '').includes(s));
    return [node?.props.style].flat(3).filter(Boolean)
      .reduce((acc: number, st) => st?.fontSize ?? acc, 0);
  };
  expect(sizeOf('32.4')).toBe(20);
  expect(sizeOf('Blue Hole')).toBe(16);
  expect(sizeOf('32.4')).toBeGreaterThan(sizeOf('Blue Hole'));
});

it('gives the depth tabular figures so a column of dives aligns', async () => {
  const d = dive({ maxDepthM: 9.2 });
  const t = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  const node = textNodesOf(t).find((n) => String(n.children[0] ?? '').includes('9.2'));
  const style = [node?.props.style].flat(3).filter(Boolean);
  expect(style.some((s) => s?.fontVariant?.includes('tabular-nums'))).toBe(true);
});

// M1c task 1 review, Minor: this used to also assert `ellipsizeMode` is not `'head'`.
// diveSite's Text never sets ellipsizeMode at all, so that read undefined and the
// assertion passed unconditionally — it would only have failed had someone later written
// literally `ellipsizeMode="head"`, which says nothing about whether the name actually
// wraps. `numberOfLines` below is the real mechanism (RN wraps up to that many lines and
// only then truncates) and is the one assertion this test needs to isolate the guarantee.
it('lets a long site name wrap rather than truncate', async () => {
  const d = dive({ siteName: 'Šenkýřův lom u Zbraslavi nad Vltavou' });
  const t = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  const node = textNodesOf(t).find((n) => String(n.children[0] ?? '').includes('Šenkýřův'));
  expect(node?.props.numberOfLines).toBe(2);
});

// The other half, and M3n moved which question it answers. It used to be "a logged dive shows
// no date", keyed on status; a trip header states the day, so repeating it on every row beneath
// would be noise. That reason is the Dives list's and belongs to the CALLER — see the default
// above, and this screen's own docblock for the four screens the old rule left dateless.
it('omits the date when the caller says something above the row already states the day', async () => {
  const d = dive({ date: '2026-09-05', siteName: 'Silfra', timeIn: '09:00' });
  const t = await render(
    <DiveRow dive={d} number={7} scheme="dark" units="metric" onPress={() => {}} datedByContext />,
  );
  const text = textIn(t).join(' ');
  expect(text).not.toContain('5 Sep 2026');
});

/**
 * **M3n, and the default is the whole fix.** This row withheld a logged dive's date because
 * "its trip header already states the day" — true of `DivesScreen` and of nothing else, while
 * `SearchScreen`, the map's site sheet, `DiveSiteScreen` and `DiveCenterScreen` all render this
 * same component with no header above it. Searching a site you have dived twice returned two
 * identical rows differing only by number and time of day, with no date anywhere on screen.
 *
 * So the safe answer is the default: a row states its own date unless a caller says otherwise,
 * and the next screen to reuse it gets a date rather than silence.
 */
it('carries the date by default, since most screens showing a dive row have no trip header', async () => {
  const d = dive({ date: '2026-09-05', siteName: 'Silfra', timeIn: '09:00' });
  const t = await render(<DiveRow dive={d} number={7} scheme="dark" units="metric" onPress={() => {}} />);
  expect(textIn(t).join(' ')).toContain('5 Sep 2026');
});


// M1c closing fixes, Important #4: DESIGN.md §0.6 specifies the metadata line as "Time ·
// duration · rating, middot-separated", but the row used to space its chips with a bare
// `gap` and render no middot at all. Computed via the same formatters DiveRow.tsx itself
// calls, rather than a hand-typed clock-arithmetic string, so this can't drift from
// whatever `formatTimeRange`/`formatDuration` actually produce.
it('middot-separates the time and duration chips, per §0.6', async () => {
  const d = dive({ timeIn: '09:30', durationMin: 44 });
  const t = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} datedByContext />);
  const expected = `${formatTimeRange(d.timeIn, d.durationMin)} · ${formatDuration(d.durationMin)}`;
  expect(textIn(t)).toContain(expected);
});

// The other half: RatingDots (§0.6, task 7) is drawn as circles, not typed, so it can't
// join into the same string the text chips above do — it needs its own middot Text
// between the joined chips and the dots, rendered only when both sides actually exist.
it('middot-separates the text chips from the rating dots, since dots are drawn rather than typed', async () => {
  const d = dive({ durationMin: 44, rating: 3 });
  const t = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} datedByContext />);
  const text = textIn(t);
  expect(text).toContain(formatDuration(d.durationMin));
  expect(text).toContain(' · ');
});

// M1c task 6 (DESIGN.md §0.6): ReorderControls puts its arrows in the exact slot
// DepthValue occupies, rather than beside the row, so entering reorder mode does not
// change the row's height. `depthSlot` is the seam that makes that possible without
// ReorderControls re-drawing a dive's number/site/metadata a second way — every test
// above this one already proves the DEFAULT (no `depthSlot`) path still renders
// DepthValue exactly as before; this is the other half: given an override, the depth
// value must actually be GONE, not merely joined by the override, or a row in reorder
// mode would show both and read as broken.
it('lets a caller override the depth slot, hiding the depth value rather than adding beside it', async () => {
  const d = dive({ siteName: 'Blue Hole', maxDepthM: 32.4 });
  const t = await render(
    <DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} depthSlot={<Text>ARROWS</Text>} />,
  );
  const text = textIn(t).join(' ');
  expect(text).toContain('ARROWS');
  expect(text).not.toContain('32.4');
});

// The main point of this task: row height must not change entering reorder mode. This
// test environment has no real layout engine (react-test-renderer never runs Yoga), so a
// pixel height can't be measured directly — what CAN be pinned is the fact this height
// actually depends on: the row's own top-level container style. `depthSlot` only ever
// swaps ONE child inside `diveRowTop`; if it ever grew to also swap in a taller
// container around the whole row, this — not a pixel measurement — is what would catch
// it.
it("keeps the row's own container style identical with or without a depthSlot override", async () => {
  const d = dive({ siteName: 'Blue Hole', maxDepthM: 32.4 });
  const plain = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  const withSlot = await render(
    <DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} depthSlot={<Text>ARROWS</Text>} />,
  );
  if (!plain.root || !withSlot.root) throw new Error('DiveRow did not render a root element');
  expect(withSlot.root.props.style).toEqual(plain.root.props.style);
});

// DESIGN.md §0.6 ("Chrome the type scale does not cover"): dive rows had no borders at
// all, so a list of them read as "one undifferentiated column." A hairline on
// `theme.border` gives the eye an edge to stop at — between one row and the next, and
// under a trip group's own first row too, since that is where the group's header (or, for
// a hand-orderable day, its DayStrip) closes off against the data beneath it.
//
// M1c closing fixes: this used to assert `borderBottomWidth`, which is exactly the "an
// assertion that a border exists would pass on either edge" trap — the row briefly shipped
// the hairline on the BOTTOM edge (M1c task 7) and this test kept passing throughout,
// because it only ever checked "some border, some colour", never which edge. It now also
// asserts `borderBottomWidth` is ABSENT, so reverting to the bottom edge reddens this test
// directly instead of leaving it silently correct on the wrong property.
it('gives the row a hairline border on theme.border, on its TOP edge specifically', async () => {
  const t = await render(<DiveRow dive={dive({ maxDepthM: 12 })} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  if (!t.root) throw new Error('DiveRow did not render a root element');
  const style = [t.root.props.style].flat(3).filter(Boolean);
  expect(style.some((s) => typeof s?.borderTopWidth === 'number' && s.borderTopWidth > 0)).toBe(true);
  expect(style.some((s) => s?.borderTopColor === themeFor('dark').border)).toBe(true);
  // Not just "no OTHER edge happens to be set" — the bottom-edge properties specifically,
  // the ones this row carried before the fix, must be gone.
  expect(style.some((s) => typeof s?.borderBottomWidth === 'number' && s.borderBottomWidth > 0)).toBe(false);
  expect(style.some((s) => s?.borderBottomColor !== undefined)).toBe(false);
});

// #5: a list row carries no mark (pick 2 B) but answers the finger — `surface` on the screen's
// ground, `border` where it stands on `surface` already (the map's sheet).
it('fills a held row with surface, or with border when it stands on surface', async () => {
  const onBg = await render(<DiveRow dive={dive({ maxDepthM: 12 })} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  expect(heldStyleOf(onBg.root!).backgroundColor).toBe(themeFor('dark').surface);
  await cleanup();
  const onSurface = await render(
    <DiveRow dive={dive({ maxDepthM: 12 })} number={1} scheme="dark" units="metric" onPress={() => {}} ground="card" />,
  );
  expect(heldStyleOf(onSurface.root!).backgroundColor).toBe(themeFor('dark').border);
  expect(onSurface.root!.queryAll((n) => String(n.props?.testID ?? '').startsWith('row-mark'))).toHaveLength(0);
});

it("recolours the row's top hairline for the light scheme rather than carrying a fixed colour", async () => {
  const t = await render(<DiveRow dive={dive({ maxDepthM: 12 })} number={1} scheme="light" units="metric" onPress={() => {}} />);
  if (!t.root) throw new Error('DiveRow did not render a root element');
  const style = [t.root.props.style].flat(3).filter(Boolean);
  expect(style.some((s) => s?.borderTopColor === themeFor('light').border)).toBe(true);
  expect(style.some((s) => s?.borderTopColor === themeFor('dark').border)).toBe(false);
});

// DESIGN.md §0.6 ("Chrome the type scale does not cover" / M1c task 7): '●' and '○' render
// at different sizes in almost every typeface — exactly what the owner saw in the running
// app — so a rating is now drawn as RATING_MAX small circles, filled or outlined, rather
// than typed. `styles.ratingDot` is the one style every dot (filled or not) carries, so
// matching on it (rather than e.g. guessing at borderRadius) finds exactly the five dots
// regardless of which are filled.
describe('rating, drawn as circles rather than typed glyphs', () => {
  function findDots(t: RenderResult, scheme: 'dark' | 'light' = 'dark') {
    const styles = makeStyles(scheme);
    if (!t.root) throw new Error('DiveRow did not render a root element');
    return t.root.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.ratingDot));
  }

  function isFilled(node: ReturnType<typeof findDots>[number], scheme: 'dark' | 'light' = 'dark') {
    const styles = makeStyles(scheme);
    return [node.props.style].flat(3).includes(styles.ratingDotFilled);
  }

  it('renders no rating dots when the dive has no rating', async () => {
    const t = await render(<DiveRow dive={dive({ maxDepthM: 12 })} number={1} scheme="dark" units="metric" onPress={() => {}} />);
    expect(findDots(t)).toHaveLength(0);
  });

  it('draws exactly RATING_MAX dots, filling only up to the rating', async () => {
    const t = await render(<DiveRow dive={dive({ rating: 3 })} number={1} scheme="dark" units="metric" onPress={() => {}} />);
    const dots = findDots(t);
    expect(dots).toHaveLength(5);
    expect(dots.filter((d) => isFilled(d))).toHaveLength(3);
  });

  // The trap this task's own brief names: a test that only counts "5 marks rendered" would
  // pass whether or not the two states are the same size, since a typed '●'/'○' pair would
  // also produce 5 marks — it's the SIZE difference between those two glyphs that broke,
  // not their count. This asserts the actual property that broke: a filled dot and an
  // empty dot must report the identical width and height, not merely both be "some size".
  it('gives filled and empty marks identical dimensions, the property the two glyphs broke', async () => {
    const t = await render(<DiveRow dive={dive({ rating: 2 })} number={1} scheme="dark" units="metric" onPress={() => {}} />);
    const dots = findDots(t);
    const filled = dots.find((d) => isFilled(d));
    const empty = dots.find((d) => !isFilled(d));
    if (!filled || !empty) throw new Error('expected both a filled and an empty dot at rating 2');

    const dims = (n: (typeof dots)[number]) => {
      const style = [n.props.style].flat(3).filter(Boolean);
      return {
        width: style.reduce((a: unknown, s: any) => s?.width ?? a, undefined),
        height: style.reduce((a: unknown, s: any) => s?.height ?? a, undefined),
      };
    };
    expect(dims(filled).width).toBeGreaterThan(0);
    expect(dims(filled).height).toBeGreaterThan(0);
    expect(dims(filled)).toEqual(dims(empty));
  });

  // §0.1: colour encodes depth and nothing else — controls (and this row-metadata chip)
  // stay monochrome. Proven the same relative way DayStrip.test.tsx proves it: every dot's
  // own ink is the theme's plain `fg`, never a depth-band hue.
  it('keeps rating marks monochrome, in the theme ink rather than any depth colour', async () => {
    const theme = themeFor('dark');
    const t = await render(<DiveRow dive={dive({ rating: 5 })} number={1} scheme="dark" units="metric" onPress={() => {}} />);
    const dots = findDots(t);
    expect(dots).toHaveLength(5);
    for (const d of dots) {
      const style = [d.props.style].flat(3).filter(Boolean);
      const bg = style.reduce((a: unknown, s: any) => s?.backgroundColor ?? a, undefined);
      const border = style.reduce((a: unknown, s: any) => s?.borderColor ?? a, undefined);
      expect(bg === theme.fg || border === theme.fg).toBe(true);
    }
  });
});

// DESIGN.md §3's unit setting reaches a row through one prop, and it has to reach BOTH of
// the places this row states a depth — the value a sighted diver reads and the label a
// screen reader speaks. They are composed from the same `formatDepth` call, so this pins
// that they cannot diverge: a row announcing "24.6 m" beside a screen showing "81 ft"
// would be the same defect as a mislabelled figure, just only audible.
it('reads and announces the depth in the system it is given', async () => {
  const d = dive({ siteName: 'Blue Hole', maxDepthM: 24.6 });
  const metric = await render(<DiveRow dive={d} number={248} scheme="dark" units="metric" onPress={() => {}} datedByContext />);
  const imperial = await render(<DiveRow dive={d} number={248} scheme="dark" units="imperial" onPress={() => {}} datedByContext />);

  expect(textIn(metric).join('')).toContain('24.6 m');
  expect(metric.root?.props.accessibilityLabel).toBe('Dive 248, Blue Hole, 24.6 m');

  expect(textIn(imperial).join('')).toContain('81 ft');
  expect(textIn(imperial).join('')).not.toContain('24.6');
  expect(imperial.root?.props.accessibilityLabel).toBe('Dive 248, Blue Hole, 81 ft');
});

// §0.1 again, from the list's own side: the row's one piece of colour is the depth value,
// and it must not move when the diver switches systems. Same dive, same band, either way.
it('draws the same dive in the same band colour whichever system it is read in', async () => {
  const d = dive({ maxDepthM: 24.6 });
  const metric = await render(<DiveRow dive={d} number={1} scheme="dark" units="metric" onPress={() => {}} />);
  const imperial = await render(<DiveRow dive={d} number={1} scheme="dark" units="imperial" onPress={() => {}} />);
  const colourOf = (t: RenderResult) =>
    textNodesOf(t)
      .flatMap((n) => [n.props.style].flat(3))
      .map((st) => (st as { color?: string } | undefined)?.color)
      .find((c) => c !== undefined && c === depthColor(24.6, 'dark'));
  expect(colourOf(metric)).toBe(depthColor(24.6, 'dark'));
  expect(colourOf(imperial)).toBe(depthColor(24.6, 'dark'));
});

// ---------------------------------------------------------------------------------------
// Czech, and the one thing `memo` makes this component's own problem (M3g)
// ---------------------------------------------------------------------------------------

/**
 * **This row is `memo`'d, so it has to hear about a language change itself.**
 *
 * Every other component in the app re-renders because its parent does. This one is wrapped in
 * `memo`, and its words come from `format/display.ts` and from `t` — neither of which is a
 * prop, so nothing about a language change is visible in the props it is compared on.
 *
 * **The props below are deliberately stable**, which is what makes this a real test rather than
 * a coincidence. In the app `DivesScreen` recreates `openDive` on every render, so `memo` is
 * defeated anyway and the row redraws whatever it does — a test that mounted the screen would
 * pass with the subscription deleted. Held stable, the memo actually bites: `useT()` inside the
 * component is the only reason the row hears anything at all.
 */
it('redraws its own words when the language changes, though its props did not', async () => {
  const onPress = () => {};
  const unfinished = dive({ id: 'p', date: '2026-08-16' });
  const missing = ['site'] as const;
  const t = await render(
    <DiveRow dive={unfinished} number={3} missing={missing} scheme="dark" units="metric" onPress={onPress} />,
  );
  expect(textIn(t)).toContain('Missing: site');

  // Rerendered with the SAME props object identities, exactly as `memo` would see them.
  // `act` is awaited: React 19's always returns a thenable, and an unawaited one leaves a
  // scope open that empties every render after it.
  await act(() => {
    setActiveLanguage('cs');
  });
  await t.rerender(
    <DiveRow dive={unfinished} number={3} missing={missing} scheme="dark" units="metric" onPress={onPress} />,
  );
  try {
    expect(textIn(t)).toContain('Chybí: lokalita');
    expect(textIn(t)).toContain('16. 8. 2026');
    expect(textIn(t)).not.toContain('Missing: site');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

it('speaks a dive number in Czech to a screen reader', async () => {
  setActiveLanguage('cs');
  try {
    const t = await render(
      <DiveRow dive={dive({ id: 'a', siteName: 'Blue Hole', maxDepthM: 18 })} number={12} scheme="dark" units="metric" onPress={() => {}} datedByContext />,
    );
    // Narrowed the way this file's own first assertion does — a null root must fail as a
    // missing render rather than as a mismatched string.
    if (!t.root) throw new Error('DiveRow did not render a root element');
    expect(t.root.props.accessibilityLabel).toBe('Ponor 12, Blue Hole, 18,0 m');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

// --- #40: what a dive is missing, as a tag under its lines ---
//
// The tag belongs to the row, not to a button of its own: the row is still the one Pressable.
// The open dive's row in a browser (#143), where `accessibilityState` is not drawn. A button takes
// `aria-current`, not `aria-selected`; a list with no dive beside it says neither.
it('says it is the current one to a browser’s screen reader', async () => {
  const current = async (selected?: boolean) => {
    const t = await render(<DiveRow dive={dive({ siteName: 'Vis' })} number={7} selected={selected} scheme="dark" units="metric" onPress={() => {}} />);
    return t.root!.props['aria-current'];
  };
  expect([await current(true), await current(false), await current()]).toEqual([true, false, undefined]);
});

describe('the missing tag (issue #40)', () => {
  // Seen in a browser (#143): the row of the dive that stands open is on `surface`, and so was the tag,
  // so the tag lost its edges there.
  it('keeps its edges on the row of the open dive', async () => {
    const ground = async (selected: boolean) => {
      const t = await render(
        <DiveRow dive={dive({ siteName: 'Shore entry' })} number={7} missing={['site']} selected={selected} scheme="dark" units="metric" onPress={() => {}} />,
      );
      const tag = t.root!.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('dark').diveMissingTag as never))[0]!;
      return StyleSheet.flatten(tag.props.style as never)['backgroundColor' as never];
    };
    expect(await ground(false)).toBe(themeFor('dark').surface);
    expect(await ground(true)).toBe(themeFor('dark').bg);
  });

  it('shows the tag, and says it in the label a screen reader announces', async () => {
    const t = await render(
      <DiveRow dive={dive({ siteName: 'Shore entry' })} number={7} missing={['maxDepth', 'duration']} scheme="dark" units="metric" onPress={() => {}} datedByContext />,
    );
    expect(textIn(t)).toContain('Missing: depth, duration');
    if (!t.root) throw new Error('DiveRow did not render a root element');
    expect(t.root.props.accessibilityLabel).toBe('Dive 7, Shore entry, Missing: depth, duration');
  });

  it('shows no tag without `missing`, or with an empty one', async () => {
    const none = await render(<DiveRow dive={dive({ siteName: 'Shore entry' })} number={7} scheme="dark" units="metric" onPress={() => {}} />);
    const empty = await render(<DiveRow dive={dive({ siteName: 'Shore entry' })} number={7} missing={[]} scheme="dark" units="metric" onPress={() => {}} />);
    expect(textIn(none).join(' ')).not.toContain('Missing');
    expect(textIn(empty).join(' ')).not.toContain('Missing');
  });

  it('still opens the dive from the whole row', async () => {
    const onPress = jest.fn();
    const d = dive({ id: 'x', siteName: 'Shore entry' });
    const t = await render(<DiveRow dive={d} number={7} missing={['site']} scheme="dark" units="metric" onPress={onPress} />);
    if (!t.root) throw new Error('DiveRow did not render a root element');
    await fireEvent.press(t.root);
    expect(onPress).toHaveBeenCalledWith('x');
  });

  it('shows no number label for a dive without a number, and no planned fallback', async () => {
    const t = await render(<DiveRow dive={dive({ siteName: 'Shore entry' })} number={undefined} scheme="dark" units="metric" onPress={() => {}} />);
    expect(textIn(t).join(' ')).not.toMatch(/#\d|planned/);
  });
});

// #261: at a large text size the depth goes under the name and the line under it is whole. It ended in dots
// (`1. 10. 20…`), and the name was cut beside the depth.
it('reads whole at a large text size, with the dots on a line of their own', async () => {
  setTextSize(3.571);
  const t = await render(
    <DiveRow dive={dive({ siteName: 'Kamena vrata', maxDepthM: 30.2, timeIn: '09:40', durationMin: 48, rating: 4 })} number={5} units="metric" scheme="dark" onPress={() => {}} />,
  );
  for (const node of textNodesOf(t)) expect(node.props.numberOfLines).toBeUndefined();
  // The middot only parts what shares a line.
  expect(textIn(t)).not.toContain(' · ');
  const styles = makeStyles('dark', 3.571);
  expect(t.root!.queryAll((n) => n.props?.style === styles.diveRowTop)[0]?.children).toHaveLength(2);
});
