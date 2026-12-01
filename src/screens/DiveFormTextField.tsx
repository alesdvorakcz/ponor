import { type ReactNode } from 'react';
import { Controller, type FieldPath } from 'react-hook-form';

import { FieldNote } from '../components/FieldNote';
import { useFocusChainStep } from '../components/FocusChain';
import { FormField, type OfferedSuggestion } from '../components/FormField';
import { type FieldInfoKey } from '../components/InfoSheet';
import { todayCalendarDate } from '../domain/datetime';
import { toInputString, type DiveFormInput } from '../domain/diveFormSchema';
import { asInlineSuggestedField, suggestFrom, suggestionHistory } from '../domain/suggest';
import { type Dive } from '../domain/types';
import { formatSuggestionMeta, formatSuggestionsTitle } from '../format/display';
import { type ColorScheme } from '../theme/tokens';
import type { CarryOverControls, FormControl } from './DiveFormScreen';

/*
 * **The dive form's text row**, in a file of its own since #63 so the *On this dive* section
 * (DiveFormOnThisDive.tsx) can draw its *Course* and *Instructor* rows with it without importing
 * the screen that imports the section. Moved unchanged from DiveFormScreen.tsx, which uses it for
 * every other typed field.
 */

export interface ControlledTextFieldProps {
  control: FormControl;
  name: FieldPath<DiveFormInput>;
  label: string;
  scheme: ColorScheme;
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad';
  multiline?: boolean;
  placeholder?: string;
  /**
   * **The keyboard's opinion about a word, switched off for the fields that hold names** (M3n).
   *
   * Forwarded straight to `FormField`, and set explicitly at the two call sites that need it
   * rather than inferred from `history` — that prop says a field autocompletes, which is a
   * different question, and `FormFieldProps.autoCapitalize` already records why these look
   * joined and are not.
   */
  autoCapitalize?: 'none' | 'sentences' | 'words';
  autoCorrect?: boolean;
  spellCheck?: boolean;
  /** §0.6's "figures in mono, names in sans" — set explicitly per field, never inferred.
   * See `FormFieldProps.mono` for why `keyboardType` is not the same question. */
  mono?: boolean;
  /** The figure's unit, drawn as a muted suffix and as the empty field's placeholder (§0.6).
   * See `FormFieldProps.unit` for why it is not `placeholder`. */
  unit?: string;
  /** DESIGN.md §0.6's carried treatment, as one prop — see `CarryOverControls`, and pass it
   * at every call site rather than only the carried ones. */
  carryOver?: CarryOverControls;
  /**
   * The dives DESIGN.md §2.3's autocomplete draws on — `useDives()`'s own list, minus the
   * dive being edited (see the render body). Passed at `buddy` and `guide` and omitted
   * everywhere else: §2.3's other two fields, site and centre, are `ControlledPlaceField`s and
   * are chosen on a page of their own (issue #19).
   *
   * **Which column it draws from is decided by `name` alone**, through
   * `asInlineSuggestedField` (domain/suggest.ts), never by a second prop spelling the field's
   * name out again beside the `name` this row already has — the same reasoning
   * `CarryOverControls` above records for its two callbacks. So a call site cannot ask for an
   * inline list on a field §2.3 does not name, or on one chosen on its own page, and cannot
   * wire a row to the wrong column.
   *
   * **A pick fills the text and nothing else.** Buddies and guides *"stay private text, not
   * user accounts"* (§2.3), so a suggestion's id is always `null` here and there is no pair for
   * this row to keep — §6's pair belongs to the two place rows.
   */
  history?: Dive[];
  /** Forwarded to `FormField.leading`: a figure glyph before the label (issue #6). */
  leading?: ReactNode;
  /** Forwarded to `FormField.info`: the field this row explains (#46). */
  info?: FieldInfoKey;
}

/**
 * A free-text or numeric field, wired straight to `FormField` — `optionalNumber` and
 * `optionalText` (diveFormSchema.ts) both accept a bare string, so nothing here has to
 * pre-parse what the diver types.
 *
 * `fieldState.error` is read from the `Controller`'s own state rather than from
 * `formState.errors` at the call site, so a field that grows a blocking rule later is
 * covered without this screen keeping a second list of which fields can fail. Note this
 * does NOT change whether the schema accepts or rejects anything; it only makes an existing
 * rejection visible.
 */
export function ControlledTextField({
  control,
  name,
  label,
  scheme,
  keyboardType,
  multiline,
  placeholder,
  autoCapitalize,
  autoCorrect,
  spellCheck,
  mono,
  unit,
  carryOver,
  history,
  leading,
  info,
}: ControlledTextFieldProps) {
  // Which of §2.3's inline-suggested fields this row is, if it is one at all — read off the
  // `name` this row already carries. See `history` above for why it is not a prop.
  const suggested = asInlineSuggestedField(name);

  // This row's place in the form's return-key walk (2026-11-14; components/FocusChain.tsx).
  // Every text field is a place the walk can land; notes takes no step of its own, because its
  // return key writes a new line.
  const step = useFocusChainStep(name, multiline !== true);
  // What a suggestion's history counts back from: dives dated after today are not history yet
  // (`historyOf`, #40's review). Read here, once per render, rather than per suggestion row.
  const today = todayCalendarDate();

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const text = toInputString(field.value);
        // §2.3's own history, ranked by `suggestFrom` — this row decides nothing about what
        // a suggestion is or what order they come in, only that this field's current text is
        // the query. Computed per render rather than memoised: it is a sort over the diver's
        // own logbook (a few thousand dives at most, DESIGN.md §4.1's own figure), and a
        // `Controller`'s render prop is a plain function call, so a hook here would be
        // illegal rather than merely unnecessary.
        //
        // Each one is drawn with what the diver has done under it (2026-11-14, the design
        // canvas's row): `suggestionHistory` counts the same dives the list is drawn from, the
        // way the logbook counts, and `display.ts` owns the words. Only for the few rows the
        // list actually shows, so it is a pass per row over the same few thousand dives. No
        // trailing figure: the canvas draws one for a site alone, and a site is chosen on its
        // own page.
        const suggestions: OfferedSuggestion[] | undefined =
          suggested !== null && history !== undefined
            ? suggestFrom(history, suggested, text).map((suggestion) => ({
                ...suggestion,
                meta: formatSuggestionMeta(suggestionHistory(history, suggested, suggestion.value, today), suggested),
              }))
            : undefined;
        return (
          <>
            <FormField
              info={info}
              ref={field.ref}
              label={label}
              leading={leading}
              value={text}
              // Typing drops the mark immediately (§0.6: "overwriting is just typing, and
              // drops the chip") — dropping first, then forwarding, so a field currently
              // showing `carried` never renders even one frame of the new text beside a mark
              // that no longer describes it.
              onChange={(newText) => {
                carryOver?.onDrop(name);
                field.onChange(newText);
              }}
              onBlur={field.onBlur}
              scheme={scheme}
              keyboardType={keyboardType}
              multiline={multiline}
              placeholder={placeholder}
              autoCapitalize={autoCapitalize}
              autoCorrect={autoCorrect}
              spellCheck={spellCheck}
              mono={mono}
              unit={unit}
              carried={carryOver?.paths.has(name)}
              cleared={carryOver?.cleared.has(name)}
              // The ring: same forward, but through `onClear` rather than `onDrop` — the two
              // gestures are told apart here and nowhere else, and §0.6's third state is what
              // hangs on the difference (`SeedState.cleared`). The value is FormField's own
              // `''` — never this field's current (possibly numeric-looking) value — so a
              // cleared cylinder size reaches `field.onChange` (and from there
              // `diveFormSchema.ts`'s coercion contract) as the same empty string
              // `optionalNumber` turns into `null`, not a derived `0`.
              onClear={(emptied) => {
                carryOver?.onClear(name);
                field.onChange(emptied);
              }}
              suggestions={suggestions}
              suggestionsTitle={
                suggested !== null && suggestions !== undefined && suggestions.length > 0
                  ? formatSuggestionsTitle(suggested, suggestions.length)
                  : undefined
              }
              returnKeyType={step?.returnKeyType}
              onSubmitEditing={step?.onSubmitEditing}
              // Picking is overwriting by another gesture, so it drops the mark exactly as
              // typing does.
              onPickSuggestion={
                suggested === null
                  ? undefined
                  : (suggestion) => {
                      carryOver?.onDrop(name);
                      field.onChange(suggestion.value);
                    }
              }
            />
            <FieldNote message={fieldState.error?.message} scheme={scheme} />
          </>
        );
      }}
    />
  );
}
