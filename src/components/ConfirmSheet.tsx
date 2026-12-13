import { useEffect, useRef } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useSheetCard } from './sheetCard';

/**
 * **A confirmation as an iOS action sheet** (issue #54, the owner's board): over the dimmed page,
 * one rounded group holding a muted mono line above a hairline and the one action, and under it a
 * separate group with *Cancel*. The caller says what the line is and what the action is called —
 * sharing a place says what sharing means, a guest's *Share* says why an account is needed — so
 * the sheet adds no words of its own but the app's *Cancel*.
 *
 * The action calls `onAction`, then `onClose`; *Cancel*, the scrim and Android's back call
 * `onClose` alone. **The action acts once per opening**: a second tap can land before the parent
 * re-renders with the sheet closed (a guest's double tap would open the account page twice), so a
 * ref, not state, shuts it from the first press until `visible` turns true again.
 */
export function ConfirmSheet({
  scheme,
  visible,
  line,
  actionLabel,
  onAction,
  onClose,
}: {
  scheme: ColorScheme;
  visible: boolean;
  line: string;
  actionLabel: string;
  onAction: () => void;
  onClose: () => void;
}) {
  const styles = makeStyles(scheme);
  const card = useSheetCard(styles);
  const insets = useSafeAreaInsets();
  const acted = useRef(false);
  useEffect(() => {
    if (visible) acted.current = false;
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        // pressable-parity: scrim
        style={styles.confirmSheetScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      />
      {/* 8 in from the sides as the sheet's neighbours are, and above the home indicator. */}
      <View style={[styles.confirmSheet, { bottom: Math.max(8, insets.bottom) }, card]} accessibilityViewIsModal>
        <View style={styles.confirmSheetGroup}>
          <Text style={styles.confirmSheetLine}>{line}</Text>
          <View style={styles.confirmSheetDivider} />
          <Pressable
            style={pressedStyle(styles, 'card', styles.confirmSheetRow)}
            onPress={() => {
              if (acted.current) return;
              acted.current = true;
              onAction();
              onClose();
            }}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
          >
            <Text style={styles.confirmSheetActionLabel}>{actionLabel}</Text>
          </Pressable>
        </View>
        <Pressable
          style={pressedStyle(styles, 'card', [styles.confirmSheetGroup, styles.confirmSheetRow])}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel')}
        >
          <Text style={styles.confirmSheetCancelLabel}>{t('common.cancel')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
