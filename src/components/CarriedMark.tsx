import { SymbolView } from 'expo-symbols';
import { Text, View, useWindowDimensions, type ColorValue, type StyleProp, type TextStyle } from 'react-native';

import { t } from '../i18n';
import { CARRIED_MARK_SIZE, makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { symbolName, type PlatformSymbol } from './symbolName';

/**
 * The return mark: **`↵`, drawn, on every field DESIGN.md §2.1's carry-over filled in.**
 *
 * It replaces the `carried ×` chip — a filled `border` pill holding the word "carried" and a
 * typed `×` behind a divider — and the reason it is a mark rather than a word is §0.6's own,
 * stated there for the rating dots and the disclosure chevron before this: **drawn, not
 * typed.** Neither bundled face (Archivo, IBM Plex Mono — theme/fonts.ts) carries a return
 * code point, so a typed `↵` renders as tofu or nothing depending on the device, which is
 * exactly the finding that kept the group headers saying "Show"/"Hide" until a chevron was
 * drawn for them. `expo-symbols` is the mechanism, as it is for the rating, the entry chips,
 * the weather skies and the condition arrows.
 *
 * **Why a return arrow carries its own meaning**, which §0.6 requires of any mark ("the test
 * is whether the mark carries the meaning or merely labels it"): the value came *back* from
 * the dive before this one. Nothing about the shape has to be memorised, and the form's own
 * header line names it in words the first time a diver meets it (`formCarriedNote`,
 * theme/styles.ts) — which is what keeps this from being the legend §0.6 rules out, rather
 * than an assertion that it could not have been one.
 *
 * **The word survives where it was actually load-bearing**: out loud. The mark is silent here (no
 * `accessibilityLabel`, exactly as the drawn condition icons are silent beside the labels they
 * supplement), and the fact it draws is spoken by the control it stands with: a group of chips by
 * its clear control, `Clear carried Entry`, and a row that holds a value by its own name since #156
 * took its ring — `Buddy, carried`, `Site: Silfra, carried`.
 *
 * **Where it stands** (#156): right before a value, on a row that holds one — `CarriedValue` below
 * for a value the row reads back, `FormField`'s own arrangement for one that is typed. A group of
 * chips holds no single value to lead, so its mark stays on its label's line, beside its ring.
 */
export const CARRIED_MARK_SYMBOL: PlatformSymbol = { ios: 'return', android: 'keyboard_return' };

export interface CarriedMarkProps {
  scheme: ColorScheme;
  /**
   * 16 by default — the §0.6 sheet's own slot, and a little under the 15 px label beside it so
   * the mark reads as quieter than the words it qualifies. A prop so the header line can ask
   * for the same mark at its own scale rather than a second component being written for it.
   */
  size?: number;
  /**
   * The mark sits on a **chosen** tile's inverted ground rather than on a row (#63: a carried
   * Training wears it in its tile's corner), so it takes that tile's own ink. A flag rather than
   * a colour, so the sheet still decides the ink — see the component's docblock.
   */
  chosen?: boolean;
}

/**
 * One return mark, muted.
 *
 * **The ink comes from the sheet, not from the caller**, which is the one place this differs
 * from the drawn condition icons (`ConditionIcon`), and the difference is not arbitrary: those
 * sit *inside* a chip or tile, whose ink inverts with its selection, so only the chip knows what
 * colour they must be.
 * A row's mark never sits on an inverted ground — a row's metadata is `fgMuted` in both themes —
 * so a `tintColor` prop would be a value every call site got a chance to get wrong for no gain.
 * `carriedMarkInk` (theme/styles.ts) is where the token meets the property, per §4.1. The one
 * mark that does sit on an inverted ground is a carried tile's (#63), and only ever on a chosen
 * one, so it is a second sheet style (`carriedMarkChosenInk`) chosen by `chosen`, not a colour.
 */
export function CarriedMark({ scheme, size = CARRIED_MARK_SIZE, chosen = false }: CarriedMarkProps) {
  const styles = makeStyles(scheme);
  const ink = chosen ? styles.carriedMarkChosenInk : styles.carriedMarkInk;
  return <SymbolView name={symbolName(CARRIED_MARK_SYMBOL)} size={size} tintColor={ink.color as ColorValue} />;
}

/**
 * **An unseen character on each side of an inline mark, across which a line may not break.** Before it,
 * because iOS takes a paragraph's alignment and line height from its first character and a drawn box has
 * neither: a text that opened with one was set from the leading edge with its lines closed up. After it,
 * because a line may break beside a box: a first word that fitted the line but not the line and the mark
 * went under it, and left the mark alone (an iPhone SE at a large text size). A browser breaks beside a
 * box whatever stands there; its text has one size, at which only a word of some 25 letters is that long.
 */
export const WORD_JOINER = '\u2060';

/**
 * **A value read back on a form row, with the return mark right before it while it is carried**
 * (#156): the Site and Centre names, the closed Cylinder row, an extra cylinder's head. The value ends
 * where it would without the mark, and the mark reads as the value's rather than the label's.
 *
 * **The mark is the first thing on the text's own line**, not a neighbour of the text: a value that
 * wraps fills the whole width it is given, so a mark beside its box stood at the row's middle, away from
 * a first line that ends at the trailing edge (seen on a 375 pt phone, where a long name left it by the
 * label).
 */
export function CarriedValue({
  carried,
  scheme,
  style,
  numberOfLines,
  children,
}: {
  carried: boolean;
  scheme: ColorScheme;
  style: StyleProp<TextStyle>;
  /** Only for the unseen copy under a field the diver is typing in (`FormField`), which is one line. */
  numberOfLines?: number;
  children: string;
}) {
  const styles = makeStyles(scheme);
  // The box is as high as the letters at the usual text size. Larger letters have their middle higher,
  // while the mark keeps its size, as every mark on the form does.
  const { fontScale } = useWindowDimensions();
  const bottom = (styles.formCarriedInline.height * fontScale - CARRIED_MARK_SIZE) / 2;
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {carried && (
        <>
          {WORD_JOINER}
          <View style={styles.formCarriedInline}>
            <View style={[styles.formCarriedInlineMark, { bottom }]}>
              <CarriedMark scheme={scheme} />
            </View>
          </View>
          {WORD_JOINER}
        </>
      )}
      {children}
    </Text>
  );
}

/**
 * DESIGN.md §0.6, M1h: **what a row reads once the diver has thrown its carried value away.**
 * The form's empty word where the value was, then the tag — *Not set · cleared* (#5) — in the
 * muted mono 11 `formFieldCleared` (theme/styles.ts) gives it.
 *
 * It lives beside the mark because it is the other half of one subject — how a row says where
 * its value came from — and the two states are only meaningful against each other: the tag
 * exists so that "nothing was carried here" and "I threw it away" stop reading the same, which
 * is a sentence about the mark as much as about the tag.
 *
 * One string rather than a word node and a tag node, because it is one reading, and splitting
 * it would let one half move without the other. A constant rather than a literal in the JSX so
 * the rows that show this state — the form's place rows and `OptionChips`, whose chip groups
 * clear as a group — cannot spell it two ways; §4.1's "duplicated field labels" exception
 * covers a *label*, and this is a rule's own vocabulary.
 */
export function clearedTag(): string {
  return t('field.cleared');
}

/**
 * What that tag says out loud: the same word without the typography.
 *
 * Announced separately (`accessibilityLabel`, at every call site) because a screen reader
 * meeting the string above reads the dot out, and the empty word before it is there to make the
 * row LOOK empty; what a listener needs is the tag.
 */
export function clearedAnnouncement(): string {
  return t('field.clearedSpoken');
}
