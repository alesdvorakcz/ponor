import { Pressable, View } from 'react-native';

import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/**
 * ⋯ — the way into a screen's own actions (issue #3, the owner's design canvas), at the trailing edge
 * of a top bar: the dive detail's record actions beside *Edit*, and since #57 a public place's
 * *Suggest a correction* and *Report*. *Edit* changes what the page says; what sits behind this acts
 * on or about the record itself (see `ActionsSheet`).
 *
 * `label` is what a screen reader says — the caller's own word, as the dive's and the place's differ
 * only in the key. `disabled` for a screen whose action is in flight: the dive's sheet has closed by
 * then, and a second press would offer to delete a dive that is already going.
 */
export function MoreButton({
  scheme,
  label,
  onPress,
  disabled = false,
}: {
  scheme: ColorScheme;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = makeStyles(scheme);
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.detailMore)}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <View style={styles.detailMoreDots}>
        <View style={styles.detailMoreDot} />
        <View style={styles.detailMoreDot} />
        <View style={styles.detailMoreDot} />
      </View>
    </Pressable>
  );
}
