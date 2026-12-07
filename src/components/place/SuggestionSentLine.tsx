import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Text, View } from 'react-native';

import { type PlaceKind } from '../../domain/placePicker';
import { takeSuggestionSent } from '../../domain/suggestion';
import { t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { symbolName, type PlatformSymbol } from '../symbolName';

/** The sent line's check, in ink. Exported so `symbolName.test.tsx` can pin its Android name. */
export const SUGGESTION_SENT_GLYPH: PlatformSymbol = { ios: 'checkmark', android: 'check' };

/**
 * **The one-time *Suggestion sent* line** (#54, strip 5): the place's page takes the mark *Send
 * suggestion* left when it comes back into view, and keeps the line until the diver leaves the
 * page. The page stays mounted under the suggest screen, so it is focus, not mount, that asks.
 */
export function SuggestionSentLine({ scheme, kind, placeId }: { scheme: ColorScheme; kind: PlaceKind; placeId: string }) {
  const styles = makeStyles(scheme);
  const [sent, setSent] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (takeSuggestionSent(placeId)) setSent(true);
      // Gone once the diver leaves the page (another screen over it), not only on unmount.
      return () => setSent(false);
    }, [placeId]),
  );
  if (!sent) return null;
  return (
    <View style={styles.suggestionSent}>
      <SymbolView name={symbolName(SUGGESTION_SENT_GLYPH)} size={18} tintColor={styles.suggestionSentText.color} />
      <Text style={styles.suggestionSentText}>{t(`suggest.sent.${kind}`)}</Text>
    </View>
  );
}
