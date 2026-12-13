import { SymbolView } from 'expo-symbols';
import { Text, View } from 'react-native';

import { type Basic } from '../domain/unfinished';
import { missingSentence } from '../format/unfinished';
import { useT } from '../i18n';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { symbolName, type PlatformSymbol } from './symbolName';

/**
 * The pencil on a dive's missing tag. Exported for `symbolName.test.tsx`, whose census holds
 * every symbol the app ships to a pin by the very object the app draws (#49), and for the dive
 * page's card, which says the same thing with the same mark.
 */
export const FILL_IN_GLYPH: PlatformSymbol = { ios: 'pencil', android: 'edit' };

/**
 * **What this dive is missing**, as a small tag under its row (#40, DESIGN.md §2.4): a pencil
 * and `Missing: site, depth`. It states what is left to fill in, not what is wrong, so it is
 * ink on `surface` and carries no hue (§0.1 — colour encodes depth and nothing else).
 *
 * It is not a control. The row it sits in is the one `Pressable` and opens the dive, which is
 * where the card offers *Fill in*; a second tap target inside a row makes which one a press
 * lands on a matter of pixels. The tag is also the one place the Dives list shows the rule, so
 * it takes `missing` already decided (`missingBasicsById`) rather than asking the rule itself.
 */
export function MissingTag({
  missing,
  scheme,
  onSurface = false,
}: {
  missing: readonly Basic[];
  scheme: ColorScheme;
  /** The row of the dive that stands open is on `surface` itself (#143), and the tag steps back to the ground. */
  onSurface?: boolean;
}) {
  // The words come from `format/unfinished.ts` and `t`, neither of which is a prop; `DiveRow`
  // is `memo`'d, so this subscription is what makes the tag redraw in a new language.
  useT();
  const styles = makeStyles(scheme);
  return (
    <View style={[styles.diveMissingTag, onSurface && styles.diveMissingTagOnSurface]}>
      <SymbolView name={symbolName(FILL_IN_GLYPH)} size={14} tintColor={themeFor(scheme).fg} />
      <Text style={styles.diveMissingTagText}>{missingSentence(missing)}</Text>
    </View>
  );
}
