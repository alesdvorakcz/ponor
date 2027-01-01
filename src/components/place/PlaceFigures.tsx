import { Text, View } from 'react-native';

import { type PlaceFigure } from '../../format/placeFigures';
import { type Styles } from '../../theme/styles';

/** The large figures under a place's name (#267, `placeFigures`). Absent when there is none. */
export function PlaceFigures({ figures, styles }: { figures: PlaceFigure[]; styles: Styles }) {
  if (figures.length === 0) return null;
  return (
    <View style={styles.placeFigures}>
      {figures.map(({ label, value, unit }) => (
        <View key={label} style={styles.placeFigure} accessible accessibilityLabel={`${label}, ${value}${unit === null ? '' : ` ${unit}`}`}>
          <Text style={styles.placeFigureLabel}>{label}</Text>
          <Text style={styles.placeFigureValue}>
            {value}
            {unit !== null && <Text style={styles.placeFigureUnit}>{` ${unit}`}</Text>}
          </Text>
        </View>
      ))}
    </View>
  );
}
