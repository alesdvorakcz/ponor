import { Text, View } from 'react-native';

import { formatMonthsLabel } from '../../format/display';
import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { FigureGlyph } from '../ConditionIcon';

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/**
 * **The *Best months* row** (#93): its label led by the calendar glyph, then twelve cells — each
 * month's localised initial over a bar, the chosen months in ink on an ink bar, the rest muted on a
 * hairline bar (`monthStrip*`). No colour (§0.1). A screen reader hears the chosen months by name
 * (`formatMonthsLabel`) rather than twelve letters.
 */
export function MonthStrip({ months, styles, scheme }: { months: readonly number[]; styles: Styles; scheme: ColorScheme }) {
  const initials = t('site.monthInitials').split(' ');
  const chosen = new Set(months);
  return (
    <View style={styles.monthStrip}>
      <View style={styles.detailLabelLed}>
        <FigureGlyph figure="months" scheme={scheme} />
        <Text style={styles.factLabel}>{t('site.bestMonths')}</Text>
      </View>
      <View style={styles.monthStripCells} accessible accessibilityLabel={formatMonthsLabel(months)}>
        {MONTHS.map((month) => {
          const on = chosen.has(month);
          return (
            <View key={month} style={styles.monthStripCell}>
              <Text style={[styles.monthStripInitial, on && styles.monthStripInitialOn]}>{initials[month - 1] ?? ''}</Text>
              <View style={[styles.monthStripBar, on && styles.monthStripBarOn]} />
            </View>
          );
        })}
      </View>
    </View>
  );
}
