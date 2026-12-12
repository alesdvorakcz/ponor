import { Pressable, Text, View, useColorScheme } from 'react-native';

import { useT } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { BusyRing } from '../BusyRing';

export interface AdminButtonProps {
  kind: 'primary' | 'secondary' | 'text';
  label: string;
  onPress(): void;
  /** Some act of the pane is on its way: the button is not pressable. */
  busy: boolean;
  /** This button's own act is the one on its way: the ring comes before the word. */
  running: boolean;
  accessibilityLabel?: string;
  /** Not pressable for a reason of the button's own (a form not yet worth saving), drawn as it is, not dimmed. */
  disabled?: boolean;
}

/**
 * **An act's button, in the three looks the admin panes use** — the inverted ink *primary*, the
 * outlined *secondary*, the bare *text* action — and what it shows while an act is on its way:
 * the button whose act it is keeps its word and gains the ring (18) 10 px before it; the pane's
 * other buttons dim to 0.35 and take no press. A button that only opens a dialog or a mode passes
 * `running={false}` and still dims while another act runs. The double-press guard is
 * `useAdminAct`'s, not this button's: `disabled` only shows what the guard already holds.
 */
export function AdminButton({ kind, label, onPress, busy, running, accessibilityLabel, disabled = false }: AdminButtonProps) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const base = kind === 'primary' ? styles.action : kind === 'secondary' ? styles.secondaryAction : styles.adminTextAction;
  const labelStyle = kind === 'primary' ? styles.actionLabel : styles.secondaryActionLabel;
  const dimmed = busy && !running;
  const ground = kind === 'secondary' ? 'pill' : 'dim';
  return (
    <Pressable
      style={pressedStyle(styles, ground, [base, dimmed && styles.adminButtonWaiting])}
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: busy || disabled, busy: running }}
    >
      <View style={styles.adminButtonRow}>
        {running && <BusyRing size={18} onAction={kind === 'primary'} />}
        <Text style={labelStyle}>{label}</Text>
      </View>
    </Pressable>
  );
}
