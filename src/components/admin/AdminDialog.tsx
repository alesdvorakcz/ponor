import { type ReactNode } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';

import { t, useT } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';

export interface AdminDialogProps {
  title: string;
  text: string;
  children?: ReactNode;
  confirm: string;
  onConfirm(): void;
  onCancel(): void;
  busy: boolean;
}

/**
 * **A confirmation as the board draws it**: a centred dialog on the `sheet` token over the
 * `scrim` (*Merge*, *Reject*, *Hide*, *Suspend*). `children` carries what the act needs besides
 * words (a note field). While `busy` both buttons are disabled, so a press during the call cannot
 * start a second one.
 */
export function AdminDialog({ title, text, children, confirm, onConfirm, onCancel, busy }: AdminDialogProps) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <View style={styles.adminDialogScrim} accessibilityViewIsModal>
      <View style={styles.adminDialog} accessibilityRole="alert">
        <Text style={styles.adminDialogTitle}>{title}</Text>
        <Text style={styles.adminDialogText}>{text}</Text>
        {children}
        <View style={styles.adminDialogActions}>
          <Pressable
            style={pressedStyle(styles, 'pill', styles.secondaryAction)}
            onPress={onCancel}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t('admin.dialog.cancel')}
            accessibilityState={{ disabled: busy }}
          >
            <Text style={styles.secondaryActionLabel}>{t('admin.dialog.cancel')}</Text>
          </Pressable>
          <Pressable
            style={pressedStyle(styles, 'pill', styles.action)}
            onPress={onConfirm}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={confirm}
            accessibilityState={{ disabled: busy }}
          >
            <Text style={styles.actionLabel}>{confirm}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
