import { Text, View } from 'react-native';

import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { MarkGlyph } from '../ConditionIcon';
import { SourcedText } from './SourceRefs';

export type PlaceMark = 'prohibited' | 'sensitive' | 'unclear';

/**
 * **A mark card under a place's name** (#93, strip 4's pick A): a `surface` card with an ink ring,
 * the mark's glyph, its name and one sentence. No colour — the ring and the glyph are ink (§0.1).
 *
 * The sentence is the caller's: research's `notice_text` with its raised numbers for *prohibited*
 * and *sensitive*, our own for *unclear*. **A card with no sentence shows its name alone** — a
 * notice before its document arrives, or with no copy and a failed fetch: the mark is the compact part's and
 * true now; its sentence is the document's.
 */
export function NoticeCard({
  mark,
  sentence,
  styles,
  scheme,
}: {
  mark: PlaceMark;
  sentence: { text: string; numbers: readonly number[] } | null;
  styles: Styles;
  scheme: ColorScheme;
}) {
  return (
    <View style={styles.noticeCard}>
      <View style={styles.noticeCardBox}>
        <MarkGlyph mark={mark} scheme={scheme} />
        <View style={styles.noticeCardWords}>
          <Text style={styles.noticeCardTitle}>{t(`site.mark.${mark}`)}</Text>
          {sentence !== null && (
            <SourcedText text={sentence.text} numbers={sentence.numbers} style={styles.noticeCardText} styles={styles} />
          )}
        </View>
      </View>
    </View>
  );
}
