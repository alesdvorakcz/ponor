import { Pressable, type ColorValue } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** The drawing's side, in points. Its 48 pt target is `infoMarkTarget`, centred on it. */
export const INFO_MARK_SIZE = 17;

/**
 * **ⓘ — "there is more about this"** (issue #46, the owner's pick on the canvas). A circled *i*
 * in muted ink after a field's label, iOS's own sign for more about a row, so it reads as pressable
 * without a chevron or a colour (§0.1) and needs no legend. Pressed, never hovered: a touch screen
 * has no hover. The target is a real 48 pt box (§0.5) whose negative margins keep the drawing's
 * own footprint in the row — `hitSlop` would be cut off by the label row's bounds.
 */
export function InfoMark({ label, onPress, scheme }: { label: string; onPress: () => void; scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.infoMarkTarget)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('info.about', { label })}
    >
      <InfoGlyph ink={themeFor(scheme).fgMuted} />
    </Pressable>
  );
}

/**
 * The drawing alone, for a row that is itself the target — the dive detail's computed rows, where
 * the whole 48 pt row opens the sheet and the mark is only the cue. Hidden from a screen reader:
 * the row announces what pressing it does.
 */
export function InfoGlyph({ ink }: { ink: ColorValue }) {
  return (
    <Svg
      width={INFO_MARK_SIZE}
      height={INFO_MARK_SIZE}
      viewBox="0 0 16 16"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Circle cx={8} cy={8} r={6.9} fill="none" stroke={ink} strokeWidth={1.25} />
      <Circle cx={8} cy={4.85} r={1} fill={ink} />
      <Line x1={8} y1={7.2} x2={8} y2={11.55} stroke={ink} strokeWidth={1.5} strokeLinecap="round" />
    </Svg>
  );
}
