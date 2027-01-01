import DateTimePicker from '@react-native-community/datetimepicker';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, Text, View, type ViewInstance } from 'react-native';

import {
  calendarDateToLocalDate,
  localDateToCalendarDate,
  localDateToTimeOfDay,
  normaliseTimeOfDay,
  timeOfDayToLocalDate,
} from '../domain/datetime';
import { formatDiveDate } from '../format/display';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { FieldLabel } from './FieldLabel';
import { useFocusChainStep } from './FocusChain';
import { useKeepInView } from './FormReveal';
import { type FieldInfoKey } from './InfoSheet';
import { usePagePicker } from './PagePicker';
// The one control that empties a form row (§4.1). This file used to draw its own chip and its
// own mono `×`, held to §0.5's floor by a `hitSlop` constant shared with the carried chip —
// two copies of one control, with the shared half being the only part that had been unified.
// Read `ClearFieldControl.tsx` for the whole account, including the part that is specifically
// about THIS row: the picker's own trigger sits immediately to the control's left, so a target
// that reached back over it would draw "clear the field" across "open the picker".
import { ClearFieldControl } from './ClearFieldControl';

export interface DateTimeFieldProps {
  /** Its place in the page's walk (`FocusChain`), and what the page knows its picker by (`PagePicker`):
   * one of a kind on its page. */
  name: string;
  /** Wraps rather than truncates, same as `FormField`'s (DESIGN.md §0.5, Czech). */
  label: string;
  /** The field this row explains (#46): an ⓘ after the label. */
  info?: FieldInfoKey;
  /**
   * The **stored string**, never a `Date`: `YYYY-MM-DD` for `mode="date"`, `HH:MM` for
   * `mode="time"`, and `''`/null for a field the diver has not recorded. DESIGN.md §10 is
   * explicit that the string form stays the one representation — "the domain, the database
   * and the sync protocol all speak the string form" — so the `Date` a picker deals in
   * exists only between this component and `domain/datetime.ts`, and never leaves either.
   */
  value: string | null;
  /** Always a string, and always `''` for "cleared" — the same contract `FormField.onChange`
   * carries, so `diveFormSchema.ts`'s `optionalText` turns an untouched field into `null`. */
  onChange: (value: string) => void;
  mode: 'date' | 'time';
  scheme: ColorScheme;
  /** What a field holding nothing at all reads as. Given even for a required field, whose
   * value should never be empty but whose control must still say something if it ever is —
   * an empty box reads as a control that failed to load rather than as an empty field. It is the
   * empty word, *Not set* (#5), drawn as `FormField`'s is (`formFieldNotSet`). */
  placeholder?: string;
  /**
   * **A value in words**, for a field that holds no date and still has an answer (#144): *Expires*'
   * *Doesn't expire*, which the diver set. Drawn while the field holds nothing, in its place and in
   * ink (`formFieldPickerWords`), with the × when `onClear` is given; a screen reader hears it as the
   * value. A date the field holds wins over it. The caller says what the × and a picked date do to
   * it; this component only draws it.
   */
  stated?: string;
  /**
   * Fired with `''` when the diver taps the `×`: the literal empty string, never a value derived
   * from what the field currently holds. `diveFormSchema.ts`'s coercion contract turns `''` into
   * `null` at the write boundary, where a stand-in such as `0` would be stored as a value
   * (DESIGN.md §10). Omitted for a required field, which then shows no `×` at all:
   * an affordance that clears a field the form will refuse to save without is worse than no
   * affordance.
   */
  onClear?: (value: string) => void;
  /**
   * `mode="time"` only: the dive's own `YYYY-MM-DD`, which is the day this time falls on.
   *
   * It decides what the picker OPENS on and nothing else — the stored value stays the
   * `HH:MM` string. Without it `timeOfDayToLocalDate` puts the time on today, and a
   * wall-clock time is not independent of its day: on a spring-forward date 02:30 does not
   * exist, so the seed normalises to 03:30 and confirming the picker unchanged rewrites the
   * dive's entry time by an hour (Android). Seeded from today, that hit any dive edited on
   * one of the two transition Sundays; seeded from the dive's own date it can only ever
   * affect a dive whose recorded time its own day genuinely did not have.
   *
   * Optional, and unread for `mode="date"`: a date picker is seeded from the value itself.
   */
  day?: string | null;
}

/**
 * A form row whose value comes from the platform's own date/time picker instead of the
 * keyboard (DESIGN.md §10, M1d: "Date and time are pickers, so an invalid value cannot be
 * entered"). The owner's call, and it resolves a real tension rather than splitting it:
 * `date` carried this form's only blocking rule, so a mistyped date was the one thing that
 * could refuse a save — squarely against §1 — and a control that cannot produce `31.8.2026`
 * removes the case instead of adjudicating it. `timeIn` gets the same treatment for the
 * quieter version of the same defect: a typo there does not block the save, it silently
 * drops the dive out of time-ordering and voids its surface interval.
 *
 * **The stored value is the string, start to finish.** The `Date` the picker hands back is
 * converted by `domain/datetime.ts` — the single owner of the `YYYY-MM-DD` / `HH:MM` forms
 * (§10) — and specifically NOT by `toISOString()`, which is UTC and would file a dive
 * picked late on the 31st under the 30th east of Greenwich. Nothing in this file builds or
 * parses either string itself; it only calls that module.
 *
 * **The trigger is ours; the picker is the OS's.** On iOS the native `compact` display is
 * itself a small tappable control, and it is 34 pt tall with no way to enlarge its hit
 * area — under §0.5's "tap targets never below 48 dp, wet hands, one thumb" that is not a
 * control this app may ship, and it would also draw the value in the OS's own format rather
 * than through `formatDiveDate`, this codebase's single owner of diver-facing date text — nor could
 * it show a field that holds nothing (#155). So
 * the field itself is an ordinary 48 dp row that looks like every other field on the form,
 * and tapping it, label and value alike, opens the platform picker: on iOS the `inline` calendar (the
 * same view `compact` expands to, reached in one tap instead of two) and the `spinner` clock; on
 * Android the platform's own modal dialogs.
 *
 * **On iOS the page draws the picker, not this row** (#155, `PagePicker`): in the keyboard's place on a
 * phone, floating from the row on a tablet, under a bar with *Done* either way. The wheel used to open
 * under its row, and the only way to close it was the value above it, which nothing said. One picker is
 * up at a time, and the page puts it away when the diver turns to anything else.
 *
 * **Opening a field that holds nothing sets it** to what the picker shows, on iOS. An untouched wheel
 * sends no value, and neither does a tap on the day a calendar already has picked, so there was no way
 * to keep the time it opened on. The × gives *Not set* back, and so does the walk when it only passes
 * through: an arrow in and an arrow on, with the picker not touched, says nothing about the dive (the
 * owner, 2026-12-18), where *Done* and a press elsewhere keep what the row shows. A value in words (`stated`) is an answer
 * and not an empty field, so opening leaves it, as it leaves a value this app cannot read. Android's
 * dialog has an *OK* of its own and sets nothing before it.
 *
 * **No `minimumDate` and no `maximumDate`, deliberately.** §2.4 logs are half-written in
 * advance, so a dive's date is routinely in the future, and divers backfill decades of
 * paper logbooks, so it is routinely far in the past. A clamp to "today" would make
 * planning a dive impossible; there is no range to enforce here.
 */
export function DateTimeField({ name, label, info, value, onChange, mode, scheme, placeholder, onClear, day, stated }: DateTimeFieldProps) {
  const styles = useStyles(scheme);
  const { at, open: raise, close, forget, show } = usePagePicker();
  const open = at === name;
  const onPage = Platform.OS === 'ios';
  const row = useRef<ViewInstance | null>(null);
  // Whether a finger is down on the value — the row's held fill (#5).
  const [held, setHeld] = useState(false);

  const stored = value ?? '';
  // "Recorded" is about whether the field HOLDS something, not about whether this app can
  // read it — deliberately, and they are not the same question. A value that is real but
  // unreadable here (a hand-edited row, an M2 sync from a client spelling dates its own way)
  // is still a value the diver put somewhere, so it is shown as it stands, next to whatever
  // the schema has to say about it, rather than replaced by "not recorded" — which would be
  // this component quietly claiming a field is empty when it is not.
  const recorded = stored.trim() !== '';
  // A value in words (#144), said only while there is no date to show.
  const said = !recorded && stated !== undefined;

  // What the diver reads. Neither branch formats anything here: a date goes through
  // `formatDiveDate` (format/display.ts owns turning a stored date into "31 Aug 2026"), and
  // a time through `normaliseTimeOfDay` (datetime.ts owns what a time string is), whose
  // canonical `HH:MM` already IS the diver-facing form — 24-hour, the way a dive slate and
  // every other time in this app reads. Both hand back an unreadable value unchanged rather
  // than inventing one, which is the same never-invent stance `formatDiveDate` documents.
  const displayText = recorded
    ? mode === 'date'
      ? formatDiveDate(stored)
      : (normaliseTimeOfDay(stored) ?? stored)
    : said
      ? stated
      : (placeholder ?? '');

  // Seeded with the stored value, or with now when there is none to read. A time is
  // seeded onto the DIVE's day (`day`), not onto today: see that prop for the hour a
  // spring-forward date used to cost.
  const picked =
    mode === 'date'
      ? calendarDateToLocalDate(stored)
      : timeOfDayToLocalDate(stored, calendarDateToLocalDate(day) ?? undefined);
  const seed = picked ?? new Date();

  // What opening put into a field an arrow led to, until the diver does something with it.
  const onTheWay = useRef<string | null>(null);

  const commit = (chosen: Date | undefined) => {
    onTheWay.current = null;
    const next = mode === 'date' ? localDateToCalendarDate(chosen) : localDateToTimeOfDay(chosen);
    // A picker that hands back nothing (dismissed, or an invalid `Date`) leaves the field
    // exactly as it was. It never writes `''` on the way out: clearing is the `×`, which is
    // a different gesture with a different meaning, and closing a picker is not a request to
    // erase what was already recorded.
    if (next !== null) onChange(next);
    // **Whether choosing also closes is a question about the CONTROL, not about the
    // platform** (M3m, found by the owner using the form).
    //
    // Android's picker is a modal dialog that has already dismissed itself by the time this
    // runs, so leaving it mounted would leave a dead dialog in the tree.
    //
    // A **spinner** (`mode="time"`) is finished with by coming to rest, and `onValueChange`
    // fires on every wheel movement — so closing on the first one would pull the control out
    // from under a thumb still turning it. It stays up until the diver says *Done* or moves on.
    //
    // A **calendar** (`mode="date"`) is finished with by one tap on one day: the choice is
    // complete the moment it arrives, so the pick IS the dismissal. Leaving it open cost the
    // owner a silently re-dated dive — he picked the 7th, reached for the field below, and
    // hit the 17th, because the calendar was still standing where that field had been.
    if (!onPage || mode === 'date') close(name);
  };

  const openPicker = (walked: boolean) => {
    // **Opening a picker is the diver saying they have finished typing** (M3m), and on a phone the
    // picker takes the keyboard's place. Only on the way in: the keyboard is already gone by the time
    // it closes.
    Keyboard.dismiss();
    raise(name);
    onTheWay.current = null;
    if (!onPage || recorded || said) return;
    const now = new Date();
    const shownFirst = mode === 'date' ? localDateToCalendarDate(now) : localDateToTimeOfDay(now);
    if (shownFirst === null) return;
    onChange(shownFirst);
    if (walked) onTheWay.current = shownFirst;
  };
  const toggle = () => (open ? close(name) : openPicker(false));
  const passed = () => {
    if (onTheWay.current !== null && onTheWay.current === stored) onClear?.('');
    onTheWay.current = null;
  };
  // The walk's arrows open it as they focus a text field, and lead on from it while it is up. Android's
  // dialog is not a place to stand in.
  const step = useFocusChainStep(onPage ? name : null, false, () => openPicker(true), passed);
  useEffect(() => {
    if (open) step?.onFocus();
  }, [open, step]);

  const picker = (
    <DateTimePicker
      value={seed}
      mode={mode}
      display={onPage ? (mode === 'date' ? 'inline' : 'spinner') : 'default'}
      // `onValueChange`/`onDismiss`, not the single `onChange` this library deprecated in
      // v9 — that one warns on every render in dev and folds "chose a value" and
      // "dismissed without choosing" into one callback that has to re-read `event.type`.
      onValueChange={(_event, date) => commit(date)}
      onDismiss={() => close(name)}
      // The one place OS chrome exposes colour to us. Both come from the tokens, never a
      // literal — §0.1 spends every hue in this app on depth, and iOS's default blue
      // accent inside a form would be a second thing colour means.
      textColor={styles.formFieldPickerInk.color}
      accentColor={styles.formFieldPickerAccent.color}
      themeVariant={scheme}
      // 24-hour, matching the `HH:MM` this app stores and every other time it prints.
      // Android only; iOS follows the device locale, which is what a diver there expects.
      is24Hour
      style={mode === 'date' ? styles.pagePickerCalendar : styles.pagePickerWheel}
    />
  );
  // After every render while it is up, and before the screen is drawn: each turn of the wheel comes
  // back here as a new value, and the page has to draw that one. Keyed, so there is one native control
  // per field: handed from one date to another it stays on the first one's month.
  useLayoutEffect(() => {
    if (!open || !onPage) return;
    show({
      name,
      // A touch on the picker is an answer, whether or not it sends a value: a tap on the day already
      // picked sends none, and a wheel sends its own only once it has come to rest.
      picker: (
        <View key={name} collapsable={false} onTouchStart={() => (onTheWay.current = null)}>
          {picker}
        </View>
      ),
      spins: mode === 'time',
      row: row.current,
    });
  });
  // The row stays above the picker as a focused field stays above the keys.
  const keepInView = useKeepInView();
  useEffect(() => {
    const node = row.current;
    if (!open || !onPage || node === null) return undefined;
    keepInView(node, true);
    return () => keepInView(node, false);
  }, [open, onPage, keepInView]);
  // A field folded away with its group takes its picker with it.
  useEffect(() => () => close(name), [close, name]);

  return (
    // The same row every other field on this form is (§0.6, M1d design pass) — label
    // leading, value trailing, hairline on the top edge.
    //
    // **`open` is this field's focus.** A picker field has no keyboard focus to read, and
    // being open is exactly the state a text field's focus marks: this is the row the diver is
    // working in. So it draws the same focus, from the same styles — since 2026-11-14 a card
    // around the row — rather than the form having two ways of saying it.
    <View style={[styles.formField, open && styles.formFieldFocused]}>
      {/* **The whole row is the press** (§0.6), as on the Site and Centre rows: the card takes a press
          nothing inside it takes, the label's above all, and is no control of its own to a screen
          reader; the value is the one button. Held, the whole card fills (#5) — the value's press
          reports the hold, and the one owner of the fill draws it: `surface` on the form's ground,
          `border` on an open row's card. */}
      <Pressable
        ref={row}
        style={(state) =>
          pressedStyle(styles, open ? 'card' : 'row', [
            styles.formFieldRow,
            styles.formFieldCard,
            open && styles.formFieldCardFocused,
          ])({ ...state, pressed: state.pressed || held })
        }
        onPress={toggle}
        accessible={false}
        tabIndex={-1}
        // The page puts an open picker away when a finger comes up anywhere but on its own row
        // (`FormPage`), which answers for itself: a second press closes it, the ⓘ leaves it.
        onTouchEnd={open ? (event) => event.stopPropagation() : undefined}
      >
        <FieldLabel label={label} scheme={scheme} info={info} />
        <View style={styles.formFieldEnd}>
          <Pressable
            // pressable-parity: held
            style={styles.formFieldPicker}
            onPressIn={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            onPress={toggle}
            accessibilityRole="button"
            // Same `label: value` shape `OptionChips` already uses on this form, so a screen
            // reader announces what the field currently holds rather than only what it is for.
            accessibilityLabel={t('field.labelValue', { label, value: displayText })}
            accessibilityState={{ expanded: open }}
          >
            {/* A value in mono figures; a value in words in ink (#144); nothing yet in the one look every empty row has (#5). */}
            <Text style={recorded ? styles.formFieldPickerText : said ? styles.formFieldPickerWords : styles.formFieldNotSet}>
              {displayText}
            </Text>
          </Pressable>
          {onClear !== undefined && (recorded || said) && (
            <ClearFieldControl
              // `''`, never a value derived from what this field currently holds (`onClear`'s own
              // docblock).
              //
              // It puts the picker away as well: left up, it would show a time over a row that says
              // *Not set*. And for good: a wheel still turning must not fill the row again.
              onPress={() => {
                onClear('');
                close(name);
                forget(name);
              }}
              // No "carried" here, and the difference is real rather than a wording choice:
              // `timeIn` is fresh every dive (§2.1), so nothing on this row was ever inherited
              // — this control unsets an optional field, where a carried chip group's throws away
              // a value the previous dive supplied. Same control, two true sentences.
              //
              // **One ring, two appearance rules and two outcomes, and the second half is the
              // one a diver sees.** Here it is drawn whenever the field HOLDS something and
              // leaves nothing behind; on a carried group it is drawn only while the value is
              // still the previous dive's, and leaves *Not set · cleared*. Both follow from the same
              // sentence rather than from two policies: the tag says *you threw away something
              // you inherited*, and there is nothing on this row to inherit — a `timeIn` a
              // diver never entered and one they unset are the same absence, where a carried
              // salinity discarded and a salinity never carried are not. The control is shared
              // because emptying a row is one gesture; the treatment around it belongs to
              // carry-over, and this row has none.
              accessibilityLabel={t('field.clear', { label })}
              scheme={scheme}
            />
          )}
        </View>
      </Pressable>
      {open && !onPage && picker}
    </View>
  );
}
