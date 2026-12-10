import { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { RowMark } from './RowMark';

/**
 * **An act is a bordered pill** (#5, §0.6): 36 tall inside §0.5's 48 pt box, `fg` words — `fgMuted`
 * for an act that destroys — and `surface` while pressed. A disabled pill dims whole to 0.4. `announce` is what a
 * screen reader says when the label carries a decoration (a leading "+"); `mark` adds a line-size
 * › or ↗ after the words for an act that opens a page or leaves the app.
 */
export function OutlinePill({
  label,
  announce,
  onPress,
  scheme,
  destroys = false,
  disabled = false,
  mark,
}: {
  label: string;
  announce?: string;
  onPress: () => void;
  scheme: ColorScheme;
  destroys?: boolean;
  disabled?: boolean;
  mark?: 'page' | 'out';
}) {
  const styles = makeStyles(scheme);
    return (
    <Pressable
      style={styles.outlinePillBoxed}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={announce ?? label}
      accessibilityState={{ disabled }}
    >
      {(state) => (
        <View style={[
          pressedStyle(styles, 'pill', styles.outlinePillShape)({ ...state, pressed: state.pressed && !disabled }),
          disabled && styles.outlinePillDisabled,
        ]}>
          <Text style={destroys ? styles.outlinePillLabelQuiet : styles.outlinePillLabelBoxed}>{label}</Text>
          {mark !== undefined && <RowMark kind={mark} scheme={scheme} size="line" />}
        </View>
      )}
    </Pressable>
  );
}

/** The wrapping row of acts: 8 apart, at the 16 pt content inset, no hairline above. */
export function PillRow({ children, scheme }: { children: ReactNode; scheme: ColorScheme }) {
  return <View style={makeStyles(scheme).pillRow}>{children}</View>;
}
