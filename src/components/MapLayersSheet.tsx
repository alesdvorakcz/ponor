import { type ReactNode } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useSheetCard } from './sheetCard';

/** One kind of mark the map can show, as a row of the sheet. */
export interface LayerRow {
  key: string;
  /** The kind's own map mark — the sheet is the map's legend. */
  glyph: ReactNode;
  /** *Your dives*, *Community sites*, *Dive centres*. */
  name: string;
  /** How many there are, as a phrase; null while that is not known. */
  meta: string | null;
  on: boolean;
  /** What a screen reader hears: what pressing the row does. */
  label: string;
  onPress: () => void;
}

/**
 * **What the map shows, in the app's one sheet** (issue #113, the owner's call of 2026-12-05: one
 * filter button and a sheet in place of the capsule's three switches).
 *
 * The ⋯ sheet's ground, shape, scrim and way out (`recordSheet…`, theme/styles.ts), titled *On the
 * map*, with a card per kind of mark: its mark, its name and how many there are. **A kind that is on
 * is the card with an ink outline, and an off one's name is muted** (`mapLayerRowOutlined`, the
 * owner's pick on the board's round 2): round 1's inverted card — §0.6's treatment for a chosen
 * thing — was too loud for three of them at once, and a check at the end was a second idiom.
 *
 * A press switches the kind and the sheet stays open, so the map behind it changes as the diver
 * goes; *Close* or a press on the scrim puts it away. Any combination, none included (M3e).
 */
export function MapLayersSheet({
  scheme,
  visible,
  rows,
  onClose,
}: {
  scheme: ColorScheme;
  visible: boolean;
  rows: readonly LayerRow[];
  onClose: () => void;
}) {
  const styles = makeStyles(scheme);
  const card = useSheetCard(styles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* The scrim closes the sheet as an iOS sheet closes, and says so in the app's word for it
          (the ⋯ sheet's own arrangement). */}
      <Pressable
        // pressable-parity: scrim
        style={styles.recordSheetScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      />
      <View style={[styles.recordSheet, card]} accessibilityViewIsModal>
        <View style={styles.recordSheetHeader}>
          <Text style={styles.recordSheetTitle}>{t('map.layersTitle')}</Text>
        </View>
        <View style={styles.mapLayerList}>
          {rows.map((row) => (
            <Pressable
              key={row.key}
              style={pressedStyle(styles, 'card', [styles.recordSheetAction, row.on ? styles.mapLayerRowOutlined : styles.mapLayerRowPlain])}
              onPress={row.onPress}
              accessibilityRole="button"
              accessibilityLabel={row.label}
              accessibilityState={{ selected: row.on }}
            >
              <View style={styles.mapLayerGlyph}>{row.glyph}</View>
              <View style={styles.recordSheetActionText}>
                <Text style={[styles.recordSheetActionLabel, !row.on && styles.mapLayerNameOff]}>{row.name}</Text>
                {row.meta !== null && <Text style={styles.recordSheetActionMeta}>{row.meta}</Text>}
              </View>
            </Pressable>
          ))}
        </View>
        <Pressable
          style={pressedStyle(styles, 'card', styles.recordSheetCancel)}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
        >
          <Text style={styles.recordSheetCancelLabel}>{t('common.close')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
