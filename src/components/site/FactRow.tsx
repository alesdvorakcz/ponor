import { type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { type Styles } from '../../theme/styles';

/**
 * **One fact about a place, in the board's row** (#93): the label (led by a glyph on *Conditions*)
 * and the value on one line, and under the value the row's own note when it has one — a disputed
 * row's *sources give …*, or *Suitable for*'s sources' wording. The site page's *The site* and
 * *Conditions* both draw their rows with it, so the two sections cannot set a row two ways.
 *
 * The label is `factLabel` (it keeps its width; the value wraps), the value `siteFactValue`, ink and
 * never a band colour (§0.1) — a site depth included.
 */
export function FactRow({
  label,
  value,
  glyph,
  under,
  styles,
}: {
  label: string;
  value: string;
  /** The row's figure glyph, drawn before the label in its muted ink (strip 11). */
  glyph?: ReactNode;
  under?: string | null;
  styles: Styles;
}) {
  const labelText = <Text style={styles.factLabel}>{label}</Text>;
  return (
    <View style={styles.siteFactRow}>
      <View style={styles.siteFactRowLine}>
        {glyph === undefined ? (
          labelText
        ) : (
          <View style={styles.detailLabelLed}>
            {glyph}
            {labelText}
          </View>
        )}
        <Text style={styles.siteFactValue}>{value}</Text>
      </View>
      {under !== undefined && under !== null && <Text style={styles.variantLine}>{under}</Text>}
    </View>
  );
}
