import { SymbolView } from 'expo-symbols';
import { Fragment, useRef, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useSheetCard } from './sheetCard';
import { symbolName, type PlatformSymbol } from './symbolName';

/** One row of an `ActionsSheet`: a glyph, a label, and what the action costs or does said under it. */
export type SheetAction = {
  key: string;
  label: string;
  /** The line under the label, also its accessibility hint; none for an action that needs none. */
  meta?: string;
  glyph: PlatformSymbol;
  onPress: () => void;
};

/**
 * **A record's actions, in a sheet** (issue #3; `recordSheet` in theme/styles.ts has the canvas's
 * geometry and why a destructive act is never coloured) — extracted in #57 from the dive detail's
 * own sheet so a place's page can raise the same one: the header says which record (a title and a
 * muted line), each action is a glyph, a label and a meta line, a hairline stands between two
 * actions, and *Cancel* closes.
 *
 * What the actions are is the caller's: the dive's are *Add profile from a file* (while it has no
 * profile) and *Delete dive*, a public place's are *Suggest a correction* and *Report*. An action's
 * meta is read aloud as its hint, as Delete's cost always was — what the action takes, said under
 * its name — and an action with none draws no line and no hint. A header with no `meta` (a place
 * that knows no region) draws only the title.
 *
 * Whether the sheet closes before or after an action is the caller's too: the dive's delete
 * confirmation is raised OVER the sheet and the sheet closes once it is answered yes, while *Add
 * profile* closes it first and opens the picker only once it has gone (`onDismiss`; the screen's
 * `closeSheetThen` says why). A plain React Native `Modal`, the app's first — it holds no
 * gesture-handler gesture, which is the one thing `_layout.tsx` notes a modal would need a second
 * gesture root for.
 *
 * Mounted for as long as the screen is, with `visible` saying whether it is up, rather than mounted
 * only while open: iOS reports that a modal has finished leaving (`onDismiss`) only to one that is
 * still mounted and was hidden through `visible`.
 */
export function ActionsSheet({
  scheme,
  visible,
  title,
  meta,
  actions,
  onClose,
  onDismiss,
}: {
  scheme: ColorScheme;
  visible: boolean;
  title: string;
  meta?: string;
  actions: readonly SheetAction[];
  onClose: () => void;
  /** iOS only: the sheet has finished fading out. */
  onDismiss?: () => void;
}) {
  const styles = makeStyles(scheme);
  const card = useSheetCard(styles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onDismiss={onDismiss}>
      {/* The scrim is the whole screen behind the sheet, and pressing it closes the sheet the way
          an iOS sheet closes — a wet thumb aiming for the page behind it should not have to find
          Cancel first. It says so to a screen reader in the app's own word for closing. */}
      <Pressable
        // pressable-parity: scrim
        style={styles.recordSheetScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      />
      <View style={[styles.recordSheet, card]} accessibilityViewIsModal>
        <View style={styles.recordSheetHeader}>
          <Text style={styles.recordSheetTitle}>{title}</Text>
          {meta !== undefined && (
            <Text style={styles.recordSheetMeta} numberOfLines={1}>
              {meta}
            </Text>
          )}
        </View>
        {actions.map((action, index) => (
          <Fragment key={action.key}>
            {index > 0 && <View style={styles.recordSheetDivider} />}
            <Pressable
              style={pressedStyle(styles, 'card', styles.recordSheetAction)}
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityHint={action.meta}
            >
              <SymbolView name={symbolName(action.glyph)} size={20} tintColor={themeFor(scheme).fg} />
              <View style={styles.recordSheetActionText}>
                <Text style={styles.recordSheetActionLabel}>{action.label}</Text>
                {action.meta !== undefined && <Text style={styles.recordSheetActionMeta}>{action.meta}</Text>}
              </View>
            </Pressable>
          </Fragment>
        ))}
        <Pressable
          style={pressedStyle(styles, 'card', styles.recordSheetCancel)}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel')}
        >
          <Text style={styles.recordSheetCancelLabel}>{t('common.cancel')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/**
 * **The state an `ActionsSheet` needs, and the handshake for what follows it** (the dive detail's
 * `closeSheetThen`, shared in #57 with the place pages). `closeThen(next)` closes the sheet and
 * runs `next` only once it has gone. On iOS the sheet is a presented view controller that fades out
 * after `visible` turns false, and whatever opens next — the system file picker, another `Modal` —
 * is presented from whatever is on top: asked for during the fade, it is either presented on the
 * sheet and dismissed with it, or refused outright. So on iOS `next` waits for the Modal's
 * `onDismiss` (pass `dismissed` to it). Android and the browser report no such moment (React
 * Native's `onDismiss` is iOS-only) and have no such conflict, so they go straight on.
 *
 * `open` and `close` cancel what a press left waiting: reopened during that press's fade and then
 * closed, the sheet's next `onDismiss` would otherwise run what nobody asked for. `hide` only
 * hides, for a caller that closes the sheet as the last step of its own flow (the dive's delete).
 */
export function useActionsSheet() {
  const [visible, setVisible] = useState(false);
  const afterRef = useRef<(() => void) | null>(null);
  return {
    visible,
    open: () => {
      afterRef.current = null;
      setVisible(true);
    },
    close: () => {
      afterRef.current = null;
      setVisible(false);
    },
    hide: () => setVisible(false),
    closeThen: (next: () => void) => {
      setVisible(false);
      if (Platform.OS === 'ios') afterRef.current = next;
      else next();
    },
    dismissed: () => {
      const next = afterRef.current;
      afterRef.current = null;
      next?.();
    },
  };
}
