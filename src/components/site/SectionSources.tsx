import { Text } from 'react-native';

import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';

/**
 * **The one *Sources 2 · 3* line that closes a section of rows** (#93, strip 2) — the sorted union
 * of the sources behind the rows the section shows (`sectionSources`, domain/sitePage.ts), only
 * numbers the page's list holds. Absent when there are none, so no line points at nothing.
 */
export function SectionSources({ numbers, styles }: { numbers: readonly number[]; styles: Styles }) {
  if (numbers.length === 0) return null;
  return (
    <Text style={styles.sectionSources} accessibilityLabel={t('site.sourcesLine', { list: numbers.join(', ') })}>
      {t('site.sourcesLine', { list: numbers.join(' · ') })}
    </Text>
  );
}
