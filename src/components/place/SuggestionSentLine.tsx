import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Text, View } from 'react-native';

import { type PlaceKind } from '../../domain/placePicker';
import { takeSuggestionSent, type SuggestOutcome } from '../../domain/suggestion';
import { t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { symbolName, type PlatformSymbol } from '../symbolName';

/** The sent line's check, in ink. Exported so `symbolName.test.tsx` can pin its Android name. */
export const SUGGESTION_SENT_GLYPH: PlatformSymbol = { ios: 'checkmark', android: 'check' };

/**
 * **The one-time line back from the Suggest page** (#54, strip 5; #55, strip 5): the place's page takes
 * the mark the Suggest page left when it comes back into view, and keeps the line until the diver
 * leaves the page — *Suggestion sent …* when a suggestion went, *Saved for you …* when only the
 * diver's own version was saved; either way it says who sees the change. The page stays mounted under
 * the suggest screen, so it is focus, not mount, that asks.
 */
export function SuggestionSentLine({ scheme, kind, placeId }: { scheme: ColorScheme; kind: PlaceKind; placeId: string }) {
  const styles = makeStyles(scheme);
  const [outcome, setOutcome] = useState<SuggestOutcome | null>(null);
  useFocusEffect(
    useCallback(() => {
      const taken = takeSuggestionSent(placeId);
      if (taken !== null) setOutcome(taken);
      // Gone once the diver leaves the page (another screen over it), not only on unmount.
      return () => setOutcome(null);
    }, [placeId]),
  );
  if (outcome === null) return null;
  return (
    <View style={styles.suggestionSent}>
      <SymbolView name={symbolName(SUGGESTION_SENT_GLYPH)} size={18} tintColor={styles.suggestionSentText.color} />
      <Text style={styles.suggestionSentText}>{t(`suggest.${outcome}.${kind}`)}</Text>
    </View>
  );
}
