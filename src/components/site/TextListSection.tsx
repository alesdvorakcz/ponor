import { Text, View } from 'react-native';

import { type SourcedText as Sourced } from '../../domain/siteDetails';
import { knownSources } from '../../domain/sitePage';
import { type Styles } from '../../theme/styles';
import { SourcedText } from './SourceRefs';

/**
 * **What to expect** and **Hazards** (#93, items 10–11): a heading, then one researched text a row,
 * each with its own raised numbers. Absent, heading and all, when research has none.
 */
export function TextListSection({
  title,
  items,
  listed,
  styles,
}: {
  title: string;
  items: readonly Sourced[];
  /** The source numbers the page's list holds: the only ones a text may be raised with. */
  listed: ReadonlySet<number>;
  styles: Styles;
}) {
  if (items.length === 0) return null;
  return (
    <View>
      <Text style={styles.siteSectionTitle}>{title}</Text>
      {items.map((item, index) => (
        // By position: two highlights may read alike, and the list never reorders under the diver.
        <View key={index} style={styles.siteTextRow}>
          <SourcedText
            text={item.text}
            numbers={knownSources(item.sources, listed)}
            style={styles.siteTextRowText}
            styles={styles}
          />
        </View>
      ))}
    </View>
  );
}
