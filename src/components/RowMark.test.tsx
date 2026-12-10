import { render, screen } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';

import { paint, paintOf } from '../testing/svgPaint';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { RowMark } from './RowMark';

const flat = (style: unknown) => StyleSheet.flatten(style as never) ?? {};

it('draws › as the disclosure L turned to point right, in fgMuted, hidden from screen readers', async () => {
  await render(<RowMark kind="page" scheme="dark" />);
  const mark = screen.getByTestId('row-mark-page', {
    includeHiddenElements: true,
  });
  expect(flat(mark.props.style)).toMatchObject({
    width: 9,
    height: 9,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderRightColor: themeFor('dark').fgMuted,
    borderBottomColor: themeFor('dark').fgMuted,
    transform: [{ rotate: '-45deg' }],
  });
  expect(mark.props.accessibilityElementsHidden).toBe(true);
  expect(mark.props.importantForAccessibility).toBe('no-hide-descendants');
});

it('draws the line-size › smaller', async () => {
  await render(<RowMark kind="page" scheme="dark" size="line" />);
  const style = flat(
    screen.getByTestId('row-mark-page', { includeHiddenElements: true }).props
      .style,
  );
  expect(style.width).toBeLessThanOrEqual(7);
  expect(style.borderRightWidth).toBe(1.6);
});

it('draws ↗ with the sources’ path at 14 pt', async () => {
  const t = await render(<RowMark kind="out" scheme="dark" />);
  const path = t.root!.queryAll((n) => n.type === 'RNSVGPath')[0]!;
  expect(path.props.d).toBe('M5 2.5 H11.5 V9 M11.5 2.5 L3 11');
  expect(path.props.strokeWidth).toBe(1.4);
  expect(paintOf(path, 'stroke')).toBe(paint(themeFor('dark').fgMuted));
  expect(
    screen.getByTestId('row-mark-out', { includeHiddenElements: true }).props
      .width,
  ).toBe(14);
  expect(
    screen.getByTestId('row-mark-out', { includeHiddenElements: true }).props
      .accessibilityElementsHidden,
  ).toBe(true);
});

// The line-size ↗ (the map's *Directions* pill, Archivo 11 uppercase): the same path on its 14
// grid drawn in an 11 pt box, so its stroke scales with it and stays no heavier than the line ›.
it('draws the line-size ↗ smaller, its stroke no heavier than the line ›', async () => {
  const t = await render(<RowMark kind="out" scheme="dark" size="line" />);
  const svg = screen.getByTestId('row-mark-out', { includeHiddenElements: true });
  const path = t.root!.queryAll((n) => n.type === 'RNSVGPath')[0]!;
  expect(path.props.d).toBe('M5 2.5 H11.5 V9 M11.5 2.5 L3 11');
  expect([svg.props.width, svg.props.height]).toEqual([11, 11]);
  expect(flat(svg.props.style)).toMatchObject({ width: 11, height: 11, marginLeft: 6 });
  // Drawn on the 14 grid, the stroke a reader sees is the path's scaled by the box.
  const seen = (Number(path.props.strokeWidth) * 11) / 14;
  expect(seen).toBeLessThanOrEqual(makeStyles('dark').pageMarkLine.borderRightWidth as number);
  expect(seen).toBeLessThan(1.4);
});

it('draws ⌄ with disclosureChevron, and turns it when open', async () => {
  const styles = makeStyles('dark');
  const t = await render(<RowMark kind="fold" scheme="dark" />);
  expect(
    screen.getByTestId('row-mark-fold', { includeHiddenElements: true }).props
      .style,
  ).toEqual([styles.disclosureChevron, false]);
  await t.rerender(<RowMark kind="fold" scheme="dark" open />);
  expect(
    screen.getByTestId('row-mark-fold', { includeHiddenElements: true }).props
      .style,
  ).toEqual([styles.disclosureChevron, styles.disclosureChevronExpanded]);
});

it('paints nothing outside the palette', async () => {
  for (const scheme of ['dark', 'light'] as const) {
    const t = await render(
      <View>
        <RowMark kind="page" scheme={scheme} />
        <RowMark kind="out" scheme={scheme} />
        <RowMark kind="fold" scheme={scheme} />
      </View>,
    );
    expect(unexpectedGraphics(t, scheme)).toHaveLength(0);
  }
});

// A mark on an inverted control takes that control's own ink (§0.6: a mark inverts with its chip
// instead of vanishing on it) — `actionFg` at 0.7, as the value pill's source word does.
it.each(['dark', 'light'] as const)('draws in the inverted ink on an inverted control (%s)', async (scheme) => {
  const theme = themeFor(scheme);
  const t = await render(
    <View>
      <RowMark kind="page" size="line" ink="inverted" scheme={scheme} />
      <RowMark kind="out" ink="inverted" scheme={scheme} />
    </View>,
  );
  expect(flat(screen.getByTestId('row-mark-page', { includeHiddenElements: true }).props.style)).toMatchObject({
    borderRightColor: theme.actionFg,
    borderBottomColor: theme.actionFg,
    opacity: 0.7,
  });
  const out = screen.getByTestId('row-mark-out', { includeHiddenElements: true });
  expect(flat(out.props.style).opacity).toBe(0.7);
  expect(paintOf(t.root!.queryAll((n) => n.type === 'RNSVGPath')[0]!, 'stroke')).toBe(paint(theme.actionFg));
  expect(unexpectedGraphics(t, scheme)).toHaveLength(0);
});

it('stays in fgMuted unless told otherwise', async () => {
  await render(<RowMark kind="page" size="line" scheme="light" />);
  const style = flat(screen.getByTestId('row-mark-page', { includeHiddenElements: true }).props.style);
  expect(style.borderRightColor).toBe(themeFor('light').fgMuted);
  expect(style.opacity).toBeUndefined();
});
