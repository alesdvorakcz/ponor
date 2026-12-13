import { type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { ActLabel } from './ActLabel';
import { RowMark } from './RowMark';

/**
 * **An act is a bordered pill** (#5, §0.6): 36 tall inside §0.5's 48 pt box, `fg` words — `fgMuted`
 * for an act that destroys — and `surface` while pressed. A disabled pill dims whole to 0.4. **While its
 * own act is on its way (`running`, #153) it keeps its word at full ink and gains the ring inside it**, and
 * takes no press; the screen's other pills are the caller's to disable. `announce` is what a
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
  running = false,
  mark,
}: {
  label: string;
  announce?: string;
  onPress: () => void;
  scheme: ColorScheme;
  destroys?: boolean;
  disabled?: boolean;
  running?: boolean;
  mark?: 'page' | 'out';
}) {
  const styles = makeStyles(scheme);
  const shut = disabled || running;
  return (
    <Pressable
      style={styles.outlinePillBoxed}
      onPress={onPress}
      disabled={shut}
      accessibilityRole="button"
      accessibilityLabel={announce ?? label}
      accessibilityState={{ disabled: shut, busy: running }}
    >
      {(state) => (
        <View style={[
          pressedStyle(styles, 'pill', styles.outlinePillShape)({ ...state, pressed: state.pressed && !shut }),
          disabled && !running && styles.outlinePillDisabled,
        ]}>
          <ActLabel
            styles={styles}
            running={running}
            inPill
            scheme={scheme}
            labelStyle={destroys ? styles.outlinePillLabelQuiet : styles.outlinePillLabelBoxed}
            label={label}
          />
          {mark !== undefined && <RowMark kind={mark} scheme={scheme} size="line" />}
        </View>
      )}
    </Pressable>
  );
}

/**
 * The wrapping row of acts: 8 apart, at the 16 pt content inset, no hairline above.
 *
 * **`turning` is for a row whose pills can turn the ring** (#153): whether one does now. The ring
 * makes its pill wider, and the row could then break where it did not before the press, moving
 * everything under it. So while nothing turns the row keeps the ring's width free at its end, and
 * gives it up to the ring: it breaks in the same place either way.
 */
export function PillRow({ children, scheme, turning }: { children: ReactNode; scheme: ColorScheme; turning?: boolean }) {
  const styles = makeStyles(scheme);
  return <View style={turning === false ? [styles.pillRow, styles.pillRowRingRoom] : styles.pillRow}>{children}</View>;
}
