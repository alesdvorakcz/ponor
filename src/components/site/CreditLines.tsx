import { Text, View } from 'react-native';

import { type CreditLine } from '../../domain/sitePage';
import { formatCreditLine } from '../../format/display';
import { type Styles } from '../../theme/styles';

/**
 * **The credit at the foot of a place's page** (#93): muted mono lines on a hairline, in the order
 * `creditLines` (domain/sitePage.ts) gives them — research's, where a centre's list of sites is from
 * (#196), OpenStreetMap's (the ODbL asks for it), and the phone's own copy when the page could not ask
 * for a fresh one. Nothing about a site in particular: the centre page draws its lines with it too.
 * Absent with no line, as at most places a diver added.
 */
export function CreditLines({ lines, styles }: { lines: readonly CreditLine[]; styles: Styles }) {
  if (lines.length === 0) return null;
  return (
    <View style={styles.credit}>
      {lines.map((line) => (
        <Text key={line.kind} style={styles.creditText}>
          {formatCreditLine(line)}
        </Text>
      ))}
    </View>
  );
}
