import { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';
import { RowMark } from './RowMark';

export interface FormGroupProps {
  title: string;
  scheme: ColorScheme;
  children: ReactNode;
  /** Whether this group is open. */
  expanded: boolean;
  /** Called with the state the header press asks for — `true` to open, `false` to close. The
   * caller decides whether that happens; this component draws whatever `expanded` then says. */
  onToggle: (expanded: boolean) => void;
  /** What the group holds, in a line, drawn between the title and the chevron while it is
   * closed — so a closed *Contact* says what is inside without being opened. Gone once open,
   * when the fields say it themselves. */
  hint?: string;
  /** A second, smaller line under `hint`, drawn only while the group is closed — where the
   * hint's words come from (*from the site*), so the line itself stays the values. */
  hintCaption?: string;
}

/**
 * One of §2.2's seven collapsible groups — *Times & depth · Gas & cylinders · Conditions ·
 * Water & entry · Equipment · People · Notes & rating*, in that order — sitting below the
 * form's always-visible core strip.
 *
 * **It is controlled, and it used to own its own state.** The docblock here argued that owning
 * it was what kept `DiveFormScreen` from "having to hold an array of booleans just to render
 * seven of these", which was true right up until §2.2 made a group's openness something the app
 * REMEMBERS: the state is now read from a settings row, written back when the diver toggles
 * one, and combined with whether this dive has a value in the group at all. None of those three
 * inputs is visible from in here, and a component that held the state while the screen held the
 * rules would be two owners of one fact (§4.1) — the screen would have to reach in to correct
 * it, which is the shape that has no correct implementation.
 *
 * So the split is the plain one: the screen owns "is this group open", this owns what an open
 * group looks like. `onToggle` reports the state a press asks FOR rather than merely that a
 * press happened, so the caller never has to re-derive the current state to invert it.
 *
 * The header is a single `Pressable` at the §0.5 floor (`formGroupHeader`'s `minHeight:
 * 48`) — the brief's own "48 dp minimum tap targets, including each group's header."
 * Children are only ever mounted while `expanded`: `{expanded && ...}`, not a
 * zero-height/hidden wrapper around content that stays in the tree. A style-only hide
 * would still leave every collapsed field's label and value reachable by a plain text
 * search, which is exactly the assertion this component's own test warns against — "an
 * assertion that a group's header renders would pass whether or not its fields are
 * actually hidden."
 *
 * The disclosure state is a **chevron, drawn and rotated** (DESIGN.md §0.6: "A collapsible
 * group is marked by a chevron, not by the words 'Show'/'Hide'. **Drawn, not typed**... It
 * rotates to show state, needs no translation, and drops a word from a row that is
 * otherwise pure structure.")
 *
 * This header carried the words until M1h, on a finding that was correct and led to the
 * wrong conclusion: neither bundled font (Archivo, IBM Plex Mono) contains a chevron code
 * point, so a typed one renders as tofu or nothing, device-dependent — the same gap
 * `styles.ts` records for `reorderArrowUp`/`reorderArrowDown`. A word was one way out of
 * that; drawing the mark is the other, and §0.6 picks it for the reason it already gives
 * for rating marks. `disclosureChevron` (theme/styles.ts) is that drawing.
 *
 * **Dropping the visible word does not drop the announced one.** `accessibilityLabel` still
 * says which of the two things pressing this will do, in words, and
 * `accessibilityState.expanded` still carries the state as state — both unchanged, and both
 * are what a screen reader has always actually read here: "Show"/"Hide" was never part of
 * the announcement, so a diver using VoiceOver hears exactly what they heard before.
 *
 * **A folded summary is announced too.** The explicit label above replaces what a screen reader
 * would otherwise read off the header's children, so the folded hint (and its caption) would
 * be seen but never heard. While closed they are given as `accessibilityHint`, after the label.
 */
export function FormGroup({ title, scheme, children, expanded, onToggle, hint, hintCaption }: FormGroupProps) {
  const styles = useStyles(scheme);
  const largeText = useLargeText();

  return (
    <View style={styles.formGroup}>
      <Pressable
        style={pressedStyle(styles, 'row', styles.formGroupHeader)}
        onPress={() => onToggle(!expanded)}
        accessibilityRole="button"
        accessibilityLabel={expanded ? t('field.collapse', { title }) : t('field.expand', { title })}
        accessibilityHint={
          !expanded && hint !== undefined ? (hintCaption !== undefined ? `${hint}, ${hintCaption}` : hint) : undefined
        }
        accessibilityState={{ expanded }}
      >
        <Text style={styles.formGroupTitle}>{title}</Text>
        {!expanded && hint !== undefined && (
          <View style={styles.formGroupHintBlock}>
            <Text style={styles.formGroupHint} numberOfLines={largeText ? undefined : 1}>
              {hint}
            </Text>
            {hintCaption !== undefined && (
              <Text style={styles.formGroupHintCaption} numberOfLines={largeText ? undefined : 1}>
                {hintCaption}
              </Text>
            )}
          </View>
        )}
        {/* No `accessibilityLabel` and no role of its own: the whole 48 dp row is the
            control and already announces itself, and a mark that announced "chevron" beside
            it would have a screen reader read one button twice. */}
        <View style={styles.formGroupMark}>
          <RowMark kind="fold" open={expanded} scheme={scheme} />
        </View>
      </Pressable>
      {expanded ? <View style={styles.formGroupBody}>{children}</View> : null}
    </View>
  );
}
