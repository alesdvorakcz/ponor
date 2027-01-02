import { Text, View } from 'react-native';

import { type SiteFigures } from '../../cloud/reviews';
import { formatMonthsLabel, METADATA_SEPARATOR } from '../../format/display';
import { displayNumber, figureText, unitLabel, type UnitSystem } from '../../format/units';
import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';

/**
 * ***Water by month*** (#43, strip 7 of board b43): what divers measured, a whole degree under each month's
 * initial and a dash where nobody was. Theirs alone, with no source beside it, so it says from how many dives.
 * Drawn as *Best months* is (six to a line at the large text sizes, where a figure is wider than a twelfth), so the two strips read as one calendar. Heard month by month, those with a figure.
 */
export function WaterMonths({ months, units, styles }: { months: NonNullable<SiteFigures['waterByMonth']>; units: UnitSystem; styles: Styles }) {
  const initials = t('site.monthInitials').split(' ');
  const unit = unitLabel('temperature', units);
  const figures = months.map((month) => (month === null ? null : figureText(Math.round(displayNumber('temperature', month.average, units)))));
  const dives = months.reduce((sum, month) => sum + (month?.dives ?? 0), 0);
  const heard = figures.flatMap((figure, month) => (figure === null ? [] : [`${formatMonthsLabel([month + 1])} ${figure} ${unit}`]));
  return (
    <View style={styles.monthStrip}>
      <View style={styles.monthStripHead}>
        <View style={styles.monthStripLabelUnled}>
          <Text style={styles.factLabel}>{t('site.divers.waterByMonth')}</Text>
        </View>
        <Text style={styles.variantLine}>{[unit, t('site.divers.dives', { count: dives })].join(METADATA_SEPARATOR)}</Text>
      </View>
      <View style={styles.waterMonthCells} accessible accessibilityLabel={heard.join(', ')}>
        {figures.map((figure, month) => (
          <View key={month} style={styles.waterMonthCell}>
            <Text style={[styles.monthStripInitial, figure !== null && styles.monthStripInitialOn]}>{initials[month] ?? ''}</Text>
            <Text style={[styles.monthStripFigure, figure !== null && styles.monthStripFigureOn]}>{figure ?? '–'}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
