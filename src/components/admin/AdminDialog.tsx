import { useContext, useEffect, type ReactNode } from 'react';
import { Text, View, useColorScheme } from 'react-native';

import { t, useT } from '../../i18n';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { ActionButton } from '../ActionButton';
import { AdminOverlayContext } from './AdminOverlay';

export interface AdminDialogProps {
  title: string;
  text: string;
  children?: ReactNode;
  confirm: string;
  onConfirm(): void;
  onCancel(): void;
  busy: boolean;
  /** What the act needs is not there yet (a reason to give): the confirm dims and takes no press. */
  unavailable?: boolean;
}

/**
 * **A confirmation as the board draws it**: a centred dialog on the `sheet` token over the
 * `scrim` (*Merge*, *Reject*, *Hide*, *Suspend*). **Render it from the pane, wherever the pane
 * likes**: inside the area it draws itself over the whole area (rail, list and item), through
 * `AdminOverlayContext`, so nothing behind it can be pressed while it is open; it goes away when
 * the pane stops rendering it. `children` carries what the act needs besides words (a note
 * field) and stays live, since the pane re-renders it. While `busy` both buttons are disabled: the confirm
 * shows the ring before its word (the act is its own), the cancel dims.
 * Outside an area (no host) it draws in place.
 */
export function AdminDialog(props: AdminDialogProps) {
  const store = useContext(AdminOverlayContext);
  const body = <DialogBody {...props} />;
  useEffect(() => {
    store?.set(body);
  });
  useEffect(
    () => () => {
      store?.set(null);
    },
    [store],
  );
  return store === null ? body : null;
}

function DialogBody({ title, text, children, confirm, onConfirm, onCancel, busy, unavailable = false }: AdminDialogProps) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <View style={styles.adminDialogScrim} accessibilityViewIsModal>
      <View style={styles.adminDialog} accessibilityRole="alert">
        <Text style={styles.adminDialogTitle}>{title}</Text>
        <Text style={styles.adminDialogText}>{text}</Text>
        {children}
        <View style={styles.adminDialogActions}>
          <ActionButton kind="secondary" label={t('admin.dialog.cancel')} onPress={onCancel} busy={busy} running={false} />
          <ActionButton kind="primary" label={confirm} onPress={onConfirm} busy={busy} running={busy} unavailable={unavailable} />
        </View>
      </View>
    </View>
  );
}
