import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

export type RowMarkKind = 'page' | 'out' | 'fold';

/** The board's ↗ (`ext_glyph`): a corner and its diagonal on a 14 grid, stroked 1.4. */
const OUTSIDE_PATH = 'M5 2.5 H11.5 V9 M11.5 2.5 L3 11';
const OUTSIDE_STROKE = 1.4;
/**
 * The box each size draws that grid in: 14 in a row; 11 on a line or in a pill, where the row-size
 * ↗ outsized the words and the small › beside it. The stroke scales with the box (1.1 seen), so the
 * line ↗ stays no heavier than the line ›'s 1.6.
 */
const OUTSIDE_BOX = { row: 14, line: 11 } as const;

const hidden = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/**
 * **The trailing mark that says what a press does** (#5, §0.6): › opens a page, ↗ leaves the app,
 * ⌄ folds in place (and turns when `open`). Drawn, never typed — the bundled fonts have none of the
 * three glyphs — in `fgMuted`, and hidden from screen readers: the row announces what it does.
 * `size="line"` is the smaller mark for a pill or a mono line. `ink="inverted"` is for a mark on
 * an inverted control (the chosen *Region* pill): that control's own ink, `rowMarkInverted`.
 */
export function RowMark({
  kind,
  scheme,
  open = false,
  size = 'row',
  ink = 'muted',
}: {
  kind: RowMarkKind;
  scheme: ColorScheme;
  open?: boolean;
  size?: 'row' | 'line';
  ink?: 'muted' | 'inverted';
}) {
  const styles = makeStyles(scheme);
  const line = size === 'line';
  const inverted = ink === 'inverted';
  if (kind === 'out') {
    const box = line ? styles.outsideMarkLine : styles.outsideMark;
    const side = OUTSIDE_BOX[size];
    return (
      <Svg
        testID="row-mark-out"
        style={inverted ? [box, styles.rowMarkInverted] : box}
        width={side}
        height={side}
        viewBox="0 0 14 14"
        {...hidden}
      >
        <Path
          d={OUTSIDE_PATH}
          fill="none"
          stroke={inverted ? styles.rowMarkInverted.borderRightColor : themeFor(scheme).fgMuted}
          strokeWidth={OUTSIDE_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (kind === 'fold') {
    return (
      <View
        testID="row-mark-fold"
        style={[styles.disclosureChevron, open && styles.disclosureChevronExpanded]}
        {...hidden}
      />
    );
  }
  const box = line ? styles.pageMarkLine : styles.pageMark;
  return <View testID="row-mark-page" style={inverted ? [box, styles.rowMarkInverted] : box} {...hidden} />;
}
