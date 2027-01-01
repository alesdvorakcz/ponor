import { Pressable, useColorScheme, type LayoutChangeEvent } from 'react-native';

import { useT } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { ActLabel } from './ActLabel';

export interface ActionButtonProps {
  kind: 'primary' | 'secondary' | 'text';
  label: string;
  onPress(): void;
  /**
   * This button's own act is on its way and the diver is waiting for it: the ring comes before the
   * word. **Required, so that whoever writes a button answers whether it can keep someone waiting**
   * (#153): `false` is for a press that opens something or only writes to the phone.
   */
  running: boolean;
  /** Another act of the screen is on its way: the button dims and takes no press. */
  busy?: boolean;
  /** What it does is not possible yet (no name to save, nothing changed): it dims and takes no press. */
  unavailable?: boolean;
  /** Not pressable, drawn as it is: a write to the phone, over before a dim could be read. */
  disabled?: boolean;
  accessibilityLabel?: string;
  /** The theme of a component that is handed one; the phone's own otherwise. */
  scheme?: ColorScheme;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/**
 * **The app's button** (#153; the admin area's since #56) — the inverted ink *primary*, the outlined
 * *secondary*, the bare *text* action — and what it shows while an act is on its way (§0.6): the
 * button whose act it is keeps its word and gains the ring (`ActLabel`); the screen's others dim to
 * 0.35 and take no press. A button that only opens something passes `running={false}` and still
 * dims while another act runs.
 *
 * No screen draws a primary button of its own (`theme/pressableParity.test.ts` holds that), so the
 * next one that waits says so without anyone remembering to. The double-press guard is the
 * caller's: `disabled` is a render behind the press it follows, so it only shows what a ref in the
 * caller already holds.
 */
export function ActionButton({
  kind,
  label,
  onPress,
  running,
  busy = false,
  unavailable = false,
  disabled = false,
  accessibilityLabel,
  scheme,
  onLayout,
}: ActionButtonProps) {
  useT();
  const own = resolveScheme(useColorScheme());
  const styles = useStyles(scheme ?? own);
  const base = kind === 'primary' ? styles.action : kind === 'secondary' ? styles.secondaryAction : styles.adminTextAction;
  const shut = running || busy || unavailable || disabled;
  const dimmed = !running && (busy || unavailable);
  return (
    <Pressable
      style={pressedStyle(styles, kind === 'secondary' ? 'pill' : 'dim', dimmed ? [base, styles.controlWaiting] : base)}
      onPress={onPress}
      disabled={shut}
      onLayout={onLayout}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: shut, busy: running }}
    >
      <ActLabel
        styles={styles}
        running={running}
        onAction={kind === 'primary'}
        scheme={scheme}
        labelStyle={kind === 'primary' ? styles.actionLabel : styles.secondaryActionLabel}
        label={label}
      />
    </Pressable>
  );
}
