import { Text, View } from 'react-native';

import type { Average } from '../../cloud/reviews';
import { figureText } from '../../format/units';
import { t } from '../../i18n';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { RatingDots } from '../RatingDots';

/**
 * **An average rating as a fact row** (#43): the label, the dots filled to the nearest one with the figure
 * beside them, and, for the main one, how many divers it is from. Heard as one thing.
 */
export function RatingRow({ label, average, divers = false, scheme }: { label: string; average: Average; divers?: boolean; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  const shown = figureText(average.average, 1);
  const from = divers ? t('review.divers', { count: average.divers }) : null;
  return (
    <View style={styles.siteFactRow} accessible accessibilityLabel={[label, `${shown} / 5`, from].filter((part) => part !== null).join(', ')}>
      <View style={styles.siteFactRowLine}>
        <Text style={styles.factLabel}>{label}</Text>
        <View style={styles.ratingFigure}>
          <RatingDots rating={average.average} scheme={scheme} />
          <Text style={styles.ratingFigureText}>{shown}</Text>
        </View>
      </View>
      {from !== null && <Text style={styles.variantLine}>{from}</Text>}
    </View>
  );
}
