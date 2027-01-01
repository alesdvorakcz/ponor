import { Pressable, Text, View, useColorScheme } from 'react-native';

import { AdminGlyph } from './AdminGlyph';
import { ADMIN_VIEWS, type AdminView } from '../../domain/adminRoute';
import { t, useT } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme, themeFor } from '../../theme/resolve';
import { useStyles } from '../../theme/useStyles';

export interface AdminRailProps {
  view: AdminView;
  onSelect(view: AdminView): void;
  onBack(): void;
  /** The numbers beside the rows, filled by the lists as they learn them. Absent = no number. */
  counts?: Partial<Record<AdminView, number>>;
}

/**
 * **The rail** (220 wide): *Ponor* with the mono kicker *Admin*, the four views, and at the foot
 * the way back to the diver's own logbook. The selected row is a grey step, not a hue.
 */
export function AdminRail({ view, onSelect, onBack, counts }: AdminRailProps) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const ink = themeFor(scheme);
  return (
    <View style={[styles.rail, styles.adminRail]} accessibilityRole="navigation" accessibilityLabel={t('admin.rail.spoken')}>
      <View>
        <View style={styles.railHead}>
          <Text style={styles.railTitle}>{t('admin.rail.title')}</Text>
          <Text style={styles.adminRailKicker}>{t('admin.rail.kicker')}</Text>
        </View>
        <View style={styles.railRows}>
          {ADMIN_VIEWS.map((entry) => {
            const selected = entry === view;
            const count = counts?.[entry];
            return (
              <Pressable
                key={entry}
                style={pressedStyle(styles, 'row', [styles.railRow, selected && styles.railRowSelected])}
                onPress={() => onSelect(entry)}
                accessibilityRole="button"
                accessibilityLabel={t(`admin.rail.${entry}`)}
                accessibilityState={{ selected }}
              >
                <AdminGlyph name={entry} color={selected ? ink.fg : ink.fgMuted} />
                <Text style={selected ? styles.railRowLabelSelected : styles.railRowLabel}>
                  {t(`admin.rail.${entry}`)}
                </Text>
                {count !== undefined && <Text style={styles.adminRailRowCount}>{t('admin.rail.count', { count })}</Text>}
              </Pressable>
            );
          })}
        </View>
      </View>
      <Pressable
        style={pressedStyle(styles, 'row', [styles.railRow, styles.adminRailBack])}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('admin.rail.back')}
      >
        <AdminGlyph name="back" color={ink.fgMuted} />
        <Text style={styles.adminRailBackLabel}>{t('admin.rail.back')}</Text>
      </Pressable>
    </View>
  );
}
