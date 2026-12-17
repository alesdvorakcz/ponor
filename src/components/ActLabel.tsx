import { Text, View, type StyleProp, type TextStyle } from 'react-native';

import { type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { BusyRing } from './BusyRing';

/**
 * **A control's word, with the ring before it while its own act is on its way** (§0.6, *Waiting and
 * acting are one pattern*): the word stays, so the control still says what it is doing. The one
 * place that draws the pair, whatever shape stands round it — a button (`ActionButton`), an act's
 * pill (`OutlinePill`), the account screen's own two (and the picker's *Near me* and *Map* pills
 * until #161, whose row that asks turns the ring alone, in its glyph's place).
 *
 * `onAction` where the control is inverted, whose ring takes the label's colour; `inPill` for the
 * closer gap of a 36 pt pill, `scheme` where the control is handed its theme. At rest it is the word alone, with nothing round it.
 */
export function ActLabel({
  styles,
  running,
  onAction = false,
  inPill = false,
  scheme,
  labelStyle,
  label,
}: {
  styles: Styles;
  running: boolean;
  onAction?: boolean;
  inPill?: boolean;
  scheme?: ColorScheme;
  labelStyle: StyleProp<TextStyle>;
  label: string;
}) {
  if (!running) return <Text style={labelStyle}>{label}</Text>;
  return (
    <View style={inPill ? styles.actLabelRowInPill : styles.actLabelRow}>
      <BusyRing size={18} onAction={onAction} scheme={scheme} />
      {/* It may shrink: beside the ring a long word at a large text size wraps inside the control. */}
      <Text style={[labelStyle, styles.actLabelWord]}>{label}</Text>
    </View>
  );
}
