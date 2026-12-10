import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

export type RowMarkKind = 'page' | 'out' | 'fold';

/** The board's ↗ (`ext_glyph`): a corner and its diagonal on a 14 grid, stroked 1.4. */
const OUTSIDE_PATH = 'M5 2.5 H11.5 V9 M11.5 2.5 L3 11';
const OUTSIDE_STROKE = 1.4;

const hidden = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/**
 * **The trailing mark that says what a press does** (#5, §0.6): › opens a page, ↗ leaves the app,
 * ⌄ folds in place (and turns when `open`). Drawn, never typed — the bundled fonts have none of the
 * three glyphs — in `fgMuted`, and hidden from screen readers: the row announces what it does.
 * `size="line"` is the smaller mark for a pill or a mono line.
 */
export function RowMark({
  kind,
  scheme,
  open = false,
  size = 'row',
}: {
  kind: RowMarkKind;
  scheme: ColorScheme;
  open?: boolean;
  size?: 'row' | 'line';
}) {
  const styles = makeStyles(scheme);
  const line = size === 'line';
  if (kind === 'out') {
    return (
      <Svg
        testID="row-mark-out"
        style={line ? styles.outsideMarkLine : styles.outsideMark}
        width={14}
        height={14}
        viewBox="0 0 14 14"
        {...hidden}
      >
        <Path
          d={OUTSIDE_PATH}
          fill="none"
          stroke={themeFor(scheme).fgMuted}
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
  return <View testID="row-mark-page" style={line ? styles.pageMarkLine : styles.pageMark} {...hidden} />;
}
