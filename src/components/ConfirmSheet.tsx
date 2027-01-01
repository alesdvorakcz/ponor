import { Fragment, useEffect, useRef } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { useSheetCard } from './sheetCard';

/** One act on the sheet: `key` keys the row, `label` is its words, `onAction` runs before the close. */
export interface ConfirmAct {
  key: string;
  label: string;
  onAction: () => void;
}

/**
 * **A confirmation as an iOS action sheet** (issue #54, the owner's board): over the dimmed page,
 * one rounded group holding a muted mono line and, each under its own hairline, the acts the
 * caller names, and under it a separate group with *Cancel*. The caller says what the line is and
 * what each act is called — sharing a place says what sharing means, a guest's *Share* says why an
 * account is needed, the create page's no-position ask (#162) offers *Set position* and *Save for
 * me only* — so the sheet adds no words of its own but the app's *Cancel*.
 *
 * An act calls its `onAction`, then `onClose`; *Cancel*, the scrim and Android's back call
 * `onClose` alone. **The sheet acts once per opening, whichever act is pressed**: a second tap can
 * land before the parent re-renders with the sheet closed (a guest's double tap would open the
 * account page twice), so one ref, not state, shuts every act from the first press until
 * `visible` turns true again.
 */
export function ConfirmSheet({
  scheme,
  visible,
  line,
  actions,
  onClose,
}: {
  scheme: ColorScheme;
  visible: boolean;
  line: string;
  actions: readonly ConfirmAct[];
  onClose: () => void;
}) {
  const styles = useStyles(scheme);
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
          {actions.map((act) => (
            <Fragment key={act.key}>
              <View style={styles.confirmSheetDivider} />
              <Pressable
                style={pressedStyle(styles, 'card', styles.confirmSheetRow)}
                onPress={() => {
                  if (acted.current) return;
                  acted.current = true;
                  act.onAction();
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel={act.label}
              >
                <Text style={styles.confirmSheetActionLabel}>{act.label}</Text>
              </Pressable>
            </Fragment>
          ))}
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
