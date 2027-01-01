import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, Text, TextInput, useWindowDimensions, View, type TextInputInstance, type ViewInstance } from 'react-native';

import { type Suggestion } from '../domain/suggest';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';
import { useCaretAtEnd } from './caretAtEnd';
import { CarriedMark, CarriedValue } from './CarriedMark';
import { caretLine, COPY_END, useKeepInView, useListOpen, type LaidLine } from './FormReveal';
import { FieldLabel } from './FieldLabel';
import { type FieldInfoKey } from './InfoSheet';
import { isPad, keysOn, returnKeyOn, typedOn } from './inputKeys';

/** How long a focused block waits to be told where its caret is (issue #136). The report comes in the
 * same breath as the focus when it comes at all, so this only has to outlast one queue. */
export const CARET_REPORT_MS = 50;

/**
 * A suggestion as the list draws it (2026-11-14, the design canvas): the suggestion itself, and
 * what the diver has done with it — `meta`, the muted line under the name ("4 dives · last
 * 18 kvě 2026"). The caller's words, already formatted: this component decides where they go,
 * never what they say. A pick hands back the whole object, details and all, so nothing a caller
 * pairs with it is lost.
 */
export interface OfferedSuggestion extends Suggestion {
  readonly meta?: string | null;
}

export interface FormFieldProps {
  /** Wraps rather than truncates — never `numberOfLines`, never `ellipsizeMode` (DESIGN.md
   * §0.5: Czech runs 20-30% longer than English, so a label that fit in English must still
   * be free to grow to a second line rather than clip). */
  label: string;
  /**
   * A mark drawn before the label: one of issue #6's figure glyphs, saying which depth a row holds
   * (§0.6). It supplements the label and is not announced; the input still announces `label`.
   */
  leading?: ReactNode;
  /** The field this row explains (#46): an ⓘ after the label. */
  info?: FieldInfoKey;
  /**
   * Always a string. `diveFormSchema.ts`'s coercion contract already owns turning an
   * empty string into `null` at the write boundary (`optionalNumber`/`optionalText`), so
   * this component never has to hold or format a `number | null` itself — the
   * `Controller` render prop that wires this up is what bridges a `DiveFormValues` field
   * to one plain string.
   */
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
  /** The diver is in this field now: the page's walk asks (`FocusChain`). */
  onFocus?: () => void;
  scheme: ColorScheme;
  /**
   * Numeric fields get the decimal-pad keyboard (M1d task 4 brief); every other field
   * takes this input's own default keyboard.
   *
   * `'number-pad'` is the third option and it is not decoration: a field that counts
   * whole things must not offer a separator key at all. `decimal-pad` shows one, and on a
   * Czech, German or French device it types a comma, so such a keypad invites a fraction
   * into a field where a fraction is not merely odd but wrong. `number-pad` has no separator
   * to press.
   *
   * **Its one caller is Settings' `dives_before` now.** It was written for the cylinder
   * `count`, where a fractional value was *contradictory* in `derived.ts`'s sense and voided
   * the whole dive's gas figure; M1h replaced that field with a rig picked from chips
   * (§10), which no keypad can produce a fraction of. The option stays because the hazard is
   * a property of counting rather than of that one field — but a reader looking for the
   * cylinder count it used to name will not find one.
   *
   * `'email-address'` is M2e's, for the account screen's one address row: a keyboard with
   * `@` and `.` on it and no space bar to walk into the middle of an address. `'url'` is the
   * same for the *New dive centre* page's *Website* (issue #19): `/` and `.` on the keys.
   * `'numbers-and-punctuation'` is a site's *Altitude* (issue #31): digits with a minus sign on
   * iOS, which `'decimal-pad'` lacks, for a place below sea level.
   *
   * An iPad has no pads: it is given its keyboard instead, and the figure keeps to what its pad would
   * have typed (`inputKeys.ts`, #155).
   */
  keyboardType?:
    | 'default'
    | 'decimal-pad'
    | 'number-pad'
    | 'phone-pad'
    | 'email-address'
    | 'url'
    | 'numbers-and-punctuation';
  /** The figure can be below zero, so an iPad's keyboard may type the minus (`typedOn`): a temperature. */
  signed?: boolean;
  multiline?: boolean;
  /**
   * Masks what is typed — the account screen's password rows (signing in or up, and the new
   * password after a reset) and nothing else in this app (M2e). A password is the one value in
   * Ponor that is a secret, and the three rules that follow from that live where they can be
   * enforced (`cloud/auth.ts`): it is never logged, never wrapped into an error, and never
   * persisted anywhere but the auth call.
   *
   * **This component adds no rule of its own for it, deliberately.** A "clear the value on
   * blur" or "never hand it to `onChange`" here would break the field for its callers while
   * protecting nothing: the value has to live in the caller's state to be typed at all. Nor
   * does it add a rule about editing one (issue #29, owner's call): each platform's own secure
   * field already has one — iOS's empties on the first backspace after the diver comes back,
   * Android's takes a character per press — and the field hands on what it sends. What this
   * prop does is exactly what its name says.
   *
   * Never combined with `multiline` — React Native ignores masking on a multiline input, and
   * a password that renders in the clear because a second prop was set is precisely the kind
   * of silent failure §0.6's "shipped once and only found by using the app" collects.
   */
  secureTextEntry?: boolean;
  /**
   * Whether the keyboard capitalises for this field, and — with `autoCorrect` below — the
   * pair that stops a device "helping" with a value that is not prose.
   *
   * Set **explicitly at the two call sites that need `'none'`** rather than inferred from
   * `keyboardType` or from `secureTextEntry`, on `mono`'s own reasoning above: the two
   * questions look joined and are not. An address and a password must not be capitalised or
   * corrected; a name must still be capitalised — a buddy's or a guide's word by word (`'words'`),
   * a new site's or centre's on its own page by its first letter only (`'sentences'`, owner's call
   * on PR #35: most languages do not title-case a place, and the name joins a shared catalogue) —
   * and they reach this component through the same props.
   *
   * Omitted everywhere else, which leaves React Native's own defaults exactly as they were
   * before this prop existed.
   */
  autoCapitalize?: 'none' | 'sentences' | 'words';
  /** The other half of the pair above. An e-mail address run through autocorrect is a
   * different address, and the diver does not see it happen — and M3n found the same sentence
   * true of a **place name**: `Divoka Sarka` came back from iOS as `Divoká sarka`, an accent
   * added and a capital taken, on a word bound for a shared catalogue under the diver's name. */
  autoCorrect?: boolean;
  /**
   * Whether the platform draws its dictionary's opinion under the text (M3n).
   *
   * A third question rather than a restatement of `autoCorrect`, and they come apart in the
   * direction that matters: `autoCorrect={false}` stops the keyboard REWRITING a word, and
   * leaves the red squiggle underneath it. On a form of Czech place names that is a row of
   * misspelling marks under text that is spelled correctly.
   */
  spellCheck?: boolean;
  /** A hint that is the field's own, and wins over `emptyWord` below: Settings' *Dives before
   * Ponor* reads `0`, which is a count rather than a missing value. */
  placeholder?: string;
  /**
   * What an empty row reads while the diver is not in it (issue #5): `form.notSet` — *Not set* /
   * *Nevyplněno* — unless a caller says otherwise, and `null` for a row that stays blank (the
   * sign-in page's credentials, which are not a logbook value).
   *
   * **Never the input's placeholder.** That was §10's 2026-11-14 defect: a right-aligned hint
   * ends exactly where a right-aligned empty input draws its caret, so the caret ran through it.
   * The word is a muted `Text` in the value's place, gone the moment the row takes focus, and the
   * input announces it as its value while it is drawn.
   */
  emptyWord?: string | null;
  /**
   * DESIGN.md §0.6: "**Figures in mono, names in sans.** A depth, duration, pressure or
   * temperature is a data figure and takes Plex Mono 15 with tabular figures (§0.2); a site,
   * centre or buddy is a name and stays Archivo."
   *
   * Set **explicitly at every call site**, exactly as `DiveDetailScreen`'s own `Field.mono`
   * is, and deliberately NOT inferred from `keyboardType` above: the two answer different
   * questions. A latitude and a cylinder count both take a numeric keypad; only one of them
   * is a figure a diver reads back off a slate. Inferring it would let a new field pick up
   * the wrong face silently, which is the whole reason this form and the detail screen
   * drifted apart in the first place.
   */
  mono?: boolean;
  /**
   * The unit this field's figure is measured in — `m`, `min`, `bar`, `kg`, `°C`.
   *
   * DESIGN.md §0.6: it follows a figure "as a muted suffix, exactly as `12.2 m` reads on the
   * detail". Since issue #5 an empty row the diver is not in reads `emptyWord` alone, without the
   * unit; focused, the caret stands with the unit beside it.
   *
   * Distinct from `placeholder` above, which is for a field whose hint is not a unit — the
   * `0-3` of a conditions scale, the `1-5` of a rating. Rendering "3 0-3" would be nonsense,
   * and a single prop could not tell the two cases apart. Given both, the unit wins: the hint is
   * never drawn, and the empty row still reads `emptyWord`.
   */
  unit?: string;
  /** A muted word about where the value came from, on a stacked (multiline) row's label row —
   * the slot `OptionChips`' caption takes. A one-line row
   * keeps its value in that slot, so it has no room for one. */
  caption?: string;
  /**
   * **Carry-over filled this value** (§2.1): the row draws the return mark right before it, and a
   * screen reader hears *Buddy, carried* (#156). Owned by the caller (`DiveFormScreen.tsx` derives it
   * from `CARRIED_FIELDS`): this component has no opinion on WHY a value is carried and keeps no
   * *was this edited* of its own. A caller drops the mark by rendering without `carried`, which is
   * what happens on the first letter typed: "overwriting is just typing, and drops the chip" (§0.6).
   *
   * **No control empties it.** The value ends where every other value on the form ends, and is
   * emptied as they are, on the keyboard (#156, the owner's pick 2 A); the mark and a ring after it
   * had it end 76 pt short.
   */
  carried?: boolean;
  /**
   * DESIGN.md §2.3's autocomplete, for the fields that have it inline — the dive form's buddy and
   * guide — what `suggestFrom` (domain/suggest.ts) offered for this field's current text.
   * **Optional, and omitted at every other call site**: a field given neither this nor
   * `onPickSuggestion` renders exactly what it rendered before either existed, which is what
   * lets every other field on the dive form, both fields on Settings, and the place pages go on
   * passing neither.
   *
   * This component decides only WHERE the list goes and WHEN it is drawn; it has no opinion
   * on what belongs in it or in what order — the same split `carried` above draws, where the
   * caller knows WHY a value is carried and this knows how to show that it is. §0.6 makes the
   * position a fact about the row ("The list belongs directly under the focused row"), which
   * is why it is drawn here at all rather than by the screen: a list positioned by the caller
   * would be positioned once per field.
   */
  suggestions?: readonly OfferedSuggestion[];
  /**
   * The group header over the suggestions — "Your buddies · 3", the design canvas's cluster
   * label (2026-11-14). The caller's whole phrase, count included, for the reason `meta` is
   * the caller's: only it knows what kind of thing is being offered. Drawn only while there is
   * a suggestion under it.
   */
  suggestionsTitle?: string;
  /**
   * What the keyboard's return key says, and what pressing it does (2026-11-14, found on a
   * phone: the key closed the keyboard, so a diver walking down the form re-opened it on every
   * row). A caller that knows which field comes next passes `'next'` and moves focus in
   * `onSubmitEditing`; this component then keeps the keyboard up through the press
   * (`submitBehavior="submit"`) so it does not drop and rise again between two fields. A caller
   * that passes neither leaves the platform's own key exactly as it was. An iPhone's number pad
   * has no such key and is asked for none (`returnKeyOn`).
   */
  returnKeyType?: 'next' | 'done' | 'go';
  onSubmitEditing?: () => void;
  /**
   * What the field holds, for the platform's AutoFill (2026-11-14, the account screen): iOS
   * offers a saved address, a saved password, or a strong new one only when the field says
   * which it is (`textContentType`), and Android reads the same answer from `autoComplete`.
   * Passed through where a caller says, and left to the platform everywhere else.
   *
   * **And the opposite answer** (#31): a field whose text is published to every diver — a
   * centre's phone, email and address — must not be offered the diver's own. Saying nothing is
   * not that: Android's Autofill picks fields by their input type, and iOS may guess from the
   * keyboard. So such a field says so outright — `textContentType="none"` (React Native hands
   * iOS an empty content type), `autoComplete="off"` and, Android only, `importantForAutofill="no"`
   * (both of which take the view out of Autofill). What the keyboard itself suggests is the
   * keyboard's, and the app cannot see it.
   */
  textContentType?: 'username' | 'emailAddress' | 'password' | 'newPassword' | 'URL' | 'none';
  autoComplete?: 'email' | 'current-password' | 'new-password' | 'off';
  importantForAutofill?: 'no';
  /**
   * `false` while the value is being saved somewhere — the *New dive site* page holds its fields
   * still from Save to the row existing (issue #19), so nothing typed meanwhile is silently left
   * out of what was written. It shuts the input, the one way this row edits its value (the
   * focused clear ring that was a second went with issue #29); omitted, the field is editable as
   * it always was.
   */
  editable?: boolean;
  /**
   * The most the input takes, typed or pasted (#59): a community place's text has a cap on the
   * server, and the create page passes it so the diver meets the limit instead of losing text to
   * it. Counted in UTF-16 units by the platform, so it stops at or before the server's
   * code-point cap. Omitted, there is no limit.
   */
  maxLength?: number;
  /**
   * **One row of a card of rows** (issue #24) — the account screen holds its address and
   * password in one `surface` card, so this row draws no hairline over itself and no focus card
   * inside a card that is already the fill. Focus still shows, as the caret. Omitted everywhere
   * else, where a field is a row on the screen's own ground.
   */
  grouped?: boolean;
  /**
   * Fired with the **whole** `Suggestion` the diver tapped, never just its text — its id
   * included, so a caller that pairs a name with a record is never left holding a name and no
   * way to know which record it named (§10: *"otherwise a dive carries one site's id under
   * another's name"*).
   *
   * Deliberately NOT routed through `onChange`: a caller
   * that has to tell "the diver typed this" from "the diver picked this" still can.
   */
  onPickSuggestion?: (suggestion: Suggestion) => void;
}

/**
 * One form field (DESIGN.md §2.2, restyled to §0.6): **a row, not a box** — the label at the
 * leading edge, the typed value trailing, and a hairline on the row's own top edge. It is
 * `DiveDetailScreen`'s `Row` made typeable, which is the whole point of §0.6's form section:
 * "The form is the dive detail you can type into."
 *
 * What it replaces: a label stacked above a bordered, `surface`-filled input drawn in advance
 * for every field whether or not it was being used. §0.6: "Five bordered boxes down the core
 * strip was the heaviest chrome in the app."
 *
 * **Focus is what draws the affordance** (§0.6). While the input holds focus the row becomes a
 * `surface` card (the design canvas's, since 2026-11-14) and nothing else does, so the box
 * appears where it is wanted instead of five times over. The state is local, apart from the one
 * fact the form needs — which node to keep in view above the keyboard (`FormReveal.tsx`) — and
 * `onBlur` is still forwarded to whatever the caller passed — react-hook-form's own
 * `field.onBlur`, which is what marks a field touched — rather than being swallowed here.
 *
 * **The whole row is the field** (2026-11-14). A press anywhere on the card that no control
 * inside it takes — the label above all — focuses the input. The label used to be plain text,
 * which left the leading third of every row dead to a tap, wider still in Czech.
 *
 * `forwardRef`s its `TextInput` so a `Controller`'s `field.ref` can attach to the real
 * input for react-hook-form's own focus management, rather than being destructured and
 * discarded — the exact risk M1d task 1's probe checked for before this screen existed,
 * confirming `field.ref` forwarded straight through as a prop survives this repo's lint
 * and typecheck gates.
 */
export const FormField = forwardRef<TextInputInstance, FormFieldProps>(function FormField(
  { label, leading, info, value, onChange, onBlur, onFocus, scheme, keyboardType, signed, multiline, secureTextEntry, autoCapitalize, autoCorrect, spellCheck, placeholder, emptyWord, mono, unit, caption, carried, suggestions, suggestionsTitle, onPickSuggestion, returnKeyType, onSubmitEditing, textContentType, autoComplete, importantForAutofill, editable, maxLength, grouped },
  ref,
) {
  const styles = useStyles(scheme);
  const [focused, setFocused] = useState(false);
  // Whether the value carried its mark when the diver came in (`indented`).
  const [ledIn, setLedIn] = useState(false);
  const keepInView = useKeepInView();

  // The input, held here as well as handed to the caller: the row focuses it when the diver
  // presses the label, and react-hook-form's `field.ref` still has to reach the same input for
  // its own focus management (`setFocus`, which the form's return key now walks through).
  const inputRef = useRef<TextInputInstance | null>(null);
  const attachInput = useCallback(
    (node: TextInputInstance | null) => {
      inputRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref !== null) ref.current = node;
    },
    [ref],
  );

  const atEnd = useCaretAtEnd(inputRef);
  const { fontScale } = useWindowDimensions();
  const largeText = useLargeText();

  // The node the form keeps in view — the whole field, card AND list, since the list is what
  // has to fit above the keyboard.
  const fieldRef = useRef<ViewInstance | null>(null);
  // ...and, for a block of text, the line its caret stands on (issue #136): a long note is taller than
  // what the keyboard leaves, so the line being typed is what has to stay in view. `null` while the
  // platform has not said where the caret is, which it does a moment after the focus. It says so only
  // when the caret MOVES, though: press the very place it was left at and nothing comes, so after
  // `CARET_REPORT_MS` the place it was left at stands, or the end of a text never edited here.
  const caretRef = useRef<ViewInstance | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const leftAt = useRef<number | null>(null);
  const awaitingCaret = multiline === true && focused && caret === null;
  const valueLength = value.length;
  useEffect(() => {
    if (!awaitingCaret) return undefined;
    const timer = setTimeout(() => setCaret(leftAt.current ?? valueLength), CARET_REPORT_MS);
    return () => clearTimeout(timer);
  }, [awaitingCaret, valueLength]);
  // The lines of the unseen copy below, as the platform laid them out. Not in a browser: it scrolls a
  // block inside itself, so the block always fits, and React Native for the web reports no lines.
  const [lines, setLines] = useState<readonly LaidLine[]>([]);
  const copied = multiline === true && focused && caret !== null && Platform.OS !== 'web';
  const line = useMemo(() => (copied && caret !== null ? caretLine(lines, value, caret) : null), [copied, lines, value, caret]);
  const hold = (holding: boolean) => {
    if (fieldRef.current === null) return;
    if (holding) keepInView(fieldRef.current, true, multiline === true ? caretRef.current : undefined);
    else keepInView(fieldRef.current, false);
  };
  // Asked once the caret's line stands where the caret moved to.
  useLayoutEffect(() => {
    if (line !== null) hold(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caret's line is the one thing to follow
  }, [line]);

  // A claim about the value on the row, so it stands only while there is one.
  const showCarried = carried === true && value !== '';

  // *Not set* (issue #5): an empty row the diver is not in that has no hint of its own (a unit
  // outranks a hint, which a figure's row never shows). The caret never stands inside it; the word
  // goes on that same focus.
  const word = emptyWord === undefined ? t('form.notSet') : emptyWord;
  const showWord =
    word !== null && value === '' && !focused && (placeholder === undefined || unit !== undefined);

  // Notes, and notes alone. The detail screen renders notes as a full-width paragraph rather
  // than as a row (`detailNotes`), because a paragraph right-aligned into a trailing slot is
  // unreadable — so this follows it there: the label keeps its row, and the box drops to the
  // full width beneath it, in the slot §0.6 gives a field's second line.
  const stacked = multiline === true;
  const secret = secureTextEntry === true;

  // §0.6 gives the list to the FOCUSED row, and the same `focused` state the fill already
  // reads is what says which row that is — so a form with several autocompleting fields shows
  // one list, under the field the diver is actually in, rather than a stack of them. An empty
  // array draws nothing at all rather than an empty container: a field holding its carried
  // value matches nothing but itself, which is most of a logging session.
  const offered = focused && suggestions !== undefined ? suggestions : [];
  useListOpen(offered.length > 0);

  // **At a large text size a one-line field is read from a copy of what it holds** (#200, `formFieldCopy`):
  // the value, whole, on as many lines as it takes, its mark before it and its unit after. The input lies
  // over it and keeps its ink to itself until the diver is in it. A block already wraps.
  const copiedLine = largeText && !stacked;
  const quiet = copiedLine && !focused;
  // A carried value's mark goes with the first letter typed. At the trailing edge nothing else moved; at
  // the leading one the text would slide into the mark's place under the caret, so the place is kept
  // until the diver leaves the field.
  const indented = showCarried || (copiedLine && focused && ledIn);

  const input = (
    <TextInput
      ref={attachInput}
      style={[
        styles.formFieldInput,
        mono === true && styles.formFieldInputMono,
        stacked ? styles.formFieldInputMultiline : indented && styles.formFieldInputCarried,
        copiedLine && styles.formFieldInputLaid,
        quiet && !secret && styles.formFieldInputQuiet,
      ]}
      value={value}
      onChangeText={(text) => onChange(typedOn(keyboardType, text, signed))}
      onFocus={() => {
        setFocused(true);
        setLedIn(showCarried);
        // Under its label a value starts the line, so the empty part a press may land in is after it, and
        // the platform puts the caret there by itself.
        if (!stacked && !copiedLine) atEnd.onFocus();
        onFocus?.();
        hold(true);
      }}
      // All three, in this order: the row stops being the focused one, the form stops keeping
      // it in view, and the caller still hears about the blur it asked for.
      onBlur={() => {
        setFocused(false);
        setCaret(null);
        setLines([]);
        hold(false);
        onBlur?.();
      }}
      // A block: the line its caret is on (`caret` above). A caret only: the far end of a selection
      // being dragged may be off the screen on purpose. A word picked by a long press is where the
      // diver is, so it says the place if nothing else has.
      onSelectionChange={
        stacked
          ? ({ nativeEvent: { selection } }) => {
              leftAt.current = selection.start;
              setCaret((was) => (selection.start === selection.end ? selection.end : (was ?? selection.start)));
            }
          : ({ nativeEvent: { selection } }) => atEnd.onSelectionChange(selection, value.length)
      }
      // Ink rather than the platform's blue (2026-11-14): see `formFieldCaret`. `cursorColor`
      // is Android's half of the same thing; iOS reads both from `selectionColor`.
      selectionColor={styles.formFieldCaret.color}
      cursorColor={styles.formFieldCaret.color}
      returnKeyType={returnKeyOn(keyboardType, returnKeyType)}
      onSubmitEditing={onSubmitEditing}
      textContentType={textContentType}
      autoComplete={autoComplete}
      importantForAutofill={importantForAutofill}
      editable={editable}
      maxLength={maxLength}
      // Kept up through a press that moves focus to the next field, so the keyboard does not
      // drop and rise again between two rows. Only where a caller handles the press.
      submitBehavior={onSubmitEditing === undefined ? undefined : 'submit'}
      keyboardType={keysOn(keyboardType)}
      // A drag that begins here is the page's (#154). By default the input keeps the touch, so a drag
      // that also ended inside a tall note counted as a press on it and brought the keyboard back.
      rejectResponderTermination={false}
      multiline={multiline}
      // Passed straight through, and only where a caller asked: `undefined` leaves React
      // Native's own default in place, so every field written before these existed renders
      // exactly as it did.
      secureTextEntry={secureTextEntry}
      autoCapitalize={autoCapitalize}
      autoCorrect={isPad(keyboardType) ? false : autoCorrect}
      spellCheck={spellCheck}
      // `placeholder` is for the fields whose hint is not a unit — a conditions scale's `0-3`,
      // a rating's `1-5`. **A unit is never a placeholder any more** (2026-11-14): it is drawn
      // as the suffix below, because a right-aligned empty input puts its caret exactly where a
      // right-aligned placeholder ends, and focusing an empty `min` row drew the caret through
      // the `n`.
      //
      // *Not set* is never one either (issue #5): see `emptyWord`, and `wordNode` below.
      placeholder={unit !== undefined ? undefined : placeholder}
      placeholderTextColor={quiet ? styles.formFieldInputQuiet.color : styles.formFieldLabel.color}
      // Nothing else on the row says out loud that the value was carried (#156), and a hint is not
      // heard in a browser, so the input's own name does.
      accessibilityLabel={showCarried ? t('field.labelCarried', { label }) : label}
      // The drawn word is this field's value to a screen reader while it stands (the word itself
      // is hidden, so it is one stop, not two). Undefined otherwise, so the platform reads the
      // field's own text as it always has.
      accessibilityValue={showWord ? { text: word } : undefined}
    />
  );

  // The word itself, muted in the value's place. `pointerEvents="none"`: a press on it lands on the
  // card below, which focuses the input, exactly as a press on the label does.
  const wordNode = showWord ? (
    <Text
      style={[styles.formFieldNotSet, stacked && styles.formFieldNotSetStacked]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {word}
    </Text>
  ) : null;

  // **The return mark, right before the value** (#156). The input fills the row up to its label and
  // its text ends at the trailing edge, so a mark put before the input stands against the LABEL — where
  // M1h first had it, and on a device it read as the label's. So the mark lies over the input, before
  // an unseen copy of the text in the same face, which ends where the text itself ends. Laid over the
  // slot rather than wrapped round the input: the mark goes with the first letter typed, and an input
  // that changed its place in the tree then would be a new one, without the keyboard.
  //
  // One line, as the input is, so a value too long for the row fills it in both and the mark stands at
  // the row's start. **But an iPhone wraps a long name while the diver is not in it**, and its first line
  // then ends at the trailing edge with room before it, so there the mark opens the copy's own first
  // line (`CarriedValue`). The copy is held to one line's height, which is where that line stands.
  const wraps = Platform.OS === 'ios' && !focused && mono !== true;
  const carriedNode = showCarried && !copiedLine ? (
    <View
      style={styles.formFieldCarried}
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {wraps ? (
        <CarriedValue
          carried
          scheme={scheme}
          style={[
            styles.formFieldCarriedCopy,
            styles.formFieldCarriedFirstLine,
            { height: styles.formFieldCarriedFirstLine.lineHeight * fontScale },
            styles.formFieldCarriedUnseen,
          ]}
        >
          {value}
        </CarriedValue>
      ) : (
        <>
          <View style={styles.formFieldCarriedMark}>
            <CarriedMark scheme={scheme} />
          </View>
          <Text
            style={[styles.formFieldCarriedCopy, mono === true && styles.formFieldInputMono, styles.formFieldCarriedUnseen]}
            numberOfLines={1}
          >
            {value}
          </Text>
        </>
      )}
      {unit !== undefined && <Text style={[styles.formFieldUnit, styles.formFieldCarriedUnseen]}>{unit}</Text>}
    </View>
  ) : null;

  // What the field holds, or what stands in its place: *Not set*, a hint of its own, or nothing, whose
  // one space keeps the line its height. **Never a password**: that stays the input's own dots.
  const hint = placeholder !== undefined && unit === undefined ? placeholder : ' ';
  const read = secret ? ' ' : value !== '' ? value : focused ? ' ' : showWord ? word : hint;
  const copyNode = copiedLine ? (
    <View
      style={[styles.formFieldCopy, indented && !showCarried && styles.formFieldInputCarried]}
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <CarriedValue
        carried={showCarried}
        scheme={scheme}
        numberOfLines={focused ? 1 : undefined}
        style={[
          mono === true && !showWord ? styles.formFieldCopyMono : styles.formFieldCopyText,
          value === '' && styles.formFieldCopyMuted,
          focused && styles.formFieldCarriedUnseen,
        ]}
      >
        {read}
      </CarriedValue>
      {unit !== undefined && !showWord && <Text style={styles.formFieldUnit}>{unit}</Text>}
    </View>
  ) : null;

  // **No clear control while the diver edits a value of their own** (issue #29, owner's call,
  // undoing 2026-11-14's). The canvas draws one inside the focused field; here it pushed the
  // right-aligned value 60 pt left on every focus and back on every blur, so Next moved two rows
  // at once. Reserving its place on every row and animating the slide were both prototyped and
  // both turned down. The form's values are short and holding backspace empties them; a
  // password is left to the platform's own secure field (`secureTextEntry`). **Nor on a carried
  // value since #156**, whose mark and ring had it end 76 pt short of every other value.

  return (
    <View
      ref={fieldRef}
      style={[styles.formField, focused && styles.formFieldFocused, grouped === true && styles.formFieldGrouped]}
      // While focused, every layout change — the list arriving, growing, shrinking — re-asks
      // the form to keep this field in view, so a list that grows under the keyboard is lifted
      // above it rather than left for the diver to find.
      onLayout={focused ? () => hold(true) : undefined}
    >
      {/* The card: the field itself. A `Pressable` so that a press nothing inside it takes —
          the label above all — focuses the input; `accessible={false}` so a screen reader
          still lands on the input alone, which announces itself by the label already, and
          `tabIndex={-1}` so a browser's Tab key does too (#210). Its answer to
          the finger is the focus card it opens on (#5), so it draws no held fill of its own. */}
      <Pressable
        // pressable-parity: focus
        style={[
          styles.formFieldCard,
          grouped === true ? styles.formFieldCardGrouped : focused && styles.formFieldCardFocused,
        ]}
        onPress={() => inputRef.current?.focus()}
        accessible={false}
        tabIndex={-1}
      >
        <View style={styles.formFieldRow}>
          <FieldLabel label={label} scheme={scheme} info={info} leading={leading} />
          {!stacked ? (
            <View style={styles.formFieldValue}>
              {input}
              {!copiedLine && wordNode}
              {/* The muted suffix (§0.6), in every state but *Not set* — see `placeholder` above for why
                  an empty figure's unit is a suffix rather than a placeholder, and `emptyWord` for the
                  word that stands alone when the row is empty and unfocused. */}
              {unit !== undefined && !showWord && !copiedLine && <Text style={styles.formFieldUnit}>{unit}</Text>}
              {carriedNode}
              {copyNode}
            </View>
          ) : (
            // A block's text fills the width under its label, so what a one-line row says beside its
            // value stands on the label's line: the caption, and a carried value's mark, where a group
            // of chips has its own. No block is carried today (§2.1 leaves notes behind).
            (showCarried || caption !== undefined) && (
              <View style={styles.formFieldValue}>
                {caption !== undefined && <Text style={styles.formFieldCaption}>{caption}</Text>}
                {showCarried && <CarriedMark scheme={scheme} />}
              </View>
            )
          )}
        </View>
        {/* A block's box, with *Not set* over its first line while it stands. Wrapped whether or not
            the word is drawn, so the input is never remounted (and never loses focus) as it comes
            and goes. */}
        {stacked && (
          <View>
            {input}
            {wordNode}
            {/* The block's text again, unseen over its own in the same face and width, for the platform to
                say where its lines are; the box stands on the caret's. */}
            {copied && (
              <View
                style={styles.formFieldCaretMeasure}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Text style={styles.formFieldCaretMeasureText} onTextLayout={({ nativeEvent }) => setLines(nativeEvent.lines)}>
                  {`${value}${COPY_END}`}
                </Text>
                {line !== null && <View ref={caretRef} style={[styles.formFieldCaretMeasureLine, line]} />}
              </View>
            )}
          </View>
        )}
      </Pressable>
      {/* §2.3's autocomplete list, in the slot §0.6 fixes for it — "directly under the
          focused row" — and since 2026-11-14 under the CARD rather than inside it, on the
          screen's own ground, as the design canvas draws it: the card is the field, and the
          rows beneath are what it offers. Still inside this field's own View, so the form
          keeps the card and its list in view as one thing.

          **A tap reaches it while the keyboard is up** because both ScrollViews that host a
          `FormField` set `keyboardShouldPersistTaps="handled"` — DiveFormScreen.tsx's form
          scroll and SettingsScreen.tsx's — so a touch on a child that handles it is
          delivered rather than being swallowed as a keyboard dismissal. Without that the
          input would blur first, `focused` would go false, and this list would unmount out
          from under the finger that was pressing it. It is a property of the hosts, not of
          this component, which is why it is named here rather than assumed. */}
      {offered.length > 0 && (
        <View style={styles.formSuggestions}>
          {/* "YOUR BUDDIES · 3" — over the diver's own history, and only while there is some: a
              header over nothing would name a group that is not there. */}
          {suggestionsTitle !== undefined && (
            <Text style={styles.formSuggestionsTitle}>{suggestionsTitle}</Text>
          )}
          {offered.map((suggestion) => (
            <Pressable
              // The value, not an index: `suggestFrom` yields values that are distinct
              // case-insensitively, and a key by position would re-use a row's identity for a
              // different suggestion each keystroke.
              key={suggestion.value}
              style={pressedStyle(styles, 'row', styles.formSuggestion)}
              // The whole suggestion, id and all — see `onPickSuggestion` for why the pair
              // must not be split, and why this is not `onChange`.
              onPress={() => onPickSuggestion?.(suggestion)}
              accessibilityRole="button"
              // Names the field as well as the value: the form has two autocompleting fields
              // side by side, and "Petr, button" on its own says nothing about where a pick
              // would land.
              accessibilityLabel={t('field.fillWith', { label, value: suggestion.value })}
            >
              {/* The canvas's row: the name over what the diver has done with it. The second line
                  is drawn only when the caller has something to say — an empty `Text` would
                  still take its line. */}
              <View style={styles.formSuggestionBody}>
                <Text style={styles.formSuggestionText}>{suggestion.value}</Text>
                {suggestion.meta != null && suggestion.meta !== '' && (
                  <Text style={styles.formSuggestionMeta}>{suggestion.meta}</Text>
                )}
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
});
