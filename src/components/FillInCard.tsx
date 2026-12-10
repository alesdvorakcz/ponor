import { SymbolView } from 'expo-symbols';
import { Pressable, Text, View } from 'react-native';

import { type Basic } from '../domain/unfinished';
import { missingLine } from '../format/unfinished';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { FILL_IN_GLYPH } from './MissingTag';
import { RowMark } from './RowMark';
import { symbolName } from './symbolName';

/**
 * **"Fill in what's missing"** — an unfinished dive's page offering the one thing left to do
 * with it (#40, DESIGN.md §2.4): the pencil, the words, and what is missing muted under them
 * (`max depth · duration · end pressure`). It replaced *Complete dive*, the pill at the foot of a
 * planned dive's page, and sits where the diver's eye lands, first in the content.
 *
 * `MapCard`'s grammar on purpose — a card is the thing on this screen that is pressed rather than
 * read, and the two share their frame (`placeCard`, theme/styles.ts) — and the same ink: colour
 * encodes depth and nothing else (§0.1), so the pencil is tinted `fg` like the map glyph.
 *
 * The card does not decide whether it shows: the page draws it for a non-empty `missing` only
 * (`missingBasics`), and hands `onPress` the push to `fillDiveHref`. The button is announced as
 * one sentence, title then list, because the list is what tells a screen reader which dive-page
 * card this is.
 */
export function FillInCard({
  styles,
  scheme,
  missing,
  onPress,
}: {
  styles: Styles;
  scheme: ColorScheme;
  /** What the dive is missing, from `missingBasics`; never empty. */
  missing: readonly Basic[];
  onPress: () => void;
}) {
  const line = missingLine(missing);
  return (
    <Pressable
      style={pressedStyle(styles, 'card', styles.detailFillCard)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${t('unfinished.cardTitle')}, ${line}`}
    >
      <SymbolView name={symbolName(FILL_IN_GLYPH)} size={22} tintColor={themeFor(scheme).fg} />
      <View style={styles.detailFillCardText}>
        <Text style={styles.detailFillCardTitle}>{t('unfinished.cardTitle')}</Text>
        <Text style={styles.detailFillCardMeta}>{line}</Text>
      </View>
      {/* 10 after the words, not 22: the card's own gap taken back (#5). */}
      <View style={styles.rowMarkAfterGap}>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}
