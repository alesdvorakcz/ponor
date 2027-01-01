import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, Text, View, useColorScheme } from 'react-native';
import * as Linking from 'expo-linking';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackControl } from '../components/BackControl';
import { FormField } from '../components/FormField';
import { FormPage } from '../components/FormPage';
import { OptionChips } from '../components/OptionChips';
import { RowMark } from '../components/RowMark';
import { db } from '../db/client';
import { parseDiveCount, setDivesBefore, setLanguage, setUnitSystem } from '../db/settings';
import { useDivesBefore } from '../db/useDivesBefore';
import { useLanguagePreference } from '../db/useLanguage';
import { useUnitSystem } from '../db/useUnitSystem';
import { isDiveCount } from '../domain/diveNumber';
import { formatUnitSystem } from '../format/display';
import { UNIT_SYSTEMS, type UnitSystem } from '../format/units';
import {
  LANGUAGE_PREFERENCES,
  languageLabel,
  t,
  useT,
  type LanguagePreference,
  type TranslationKey,
} from '../i18n';
import { useForegroundReturn } from '../hooks/useForegroundReturn';
import { useLocationAccessChange } from '../hooks/useLocationAccessChange';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/** Shown when a settings write rejects. §1's "never block a save" cuts both ways, and this
 * is the other one: a diver who changes a setting and is not told the change failed is
 * looking at a screen that lies to them the next time they open it. */
function saveFailed(): string {
  return t('settings.saveFailed');
}

/** §3's own name for this row, and the leading half of what a screen reader announces about
 * it. The words are the design's ("**location access**"), not a paraphrase of them. */
function locationLabel(): string {
  return t('settings.locationLabel');
}

/**
 * The value slot before the permission has been read.
 *
 * **A screen with no answer must not state one** — M1f's rule, which the `dives_before` row
 * above keeps for the same reason and which this row can break more quietly: `denied` and
 * "not read yet" are both "not `granted`", and a row that defaulted to either would tell a
 * diver where they stand before anyone had looked. Present tense and no full stop, the same
 * shape the form's *Locating…* takes for the same kind of moment.
 */
function locationUnread(): string {
  return t('settings.locationUnread');
}

/**
 * What the row says when the system Settings app could not be opened at all.
 *
 * §1: **nothing here may fail silently and leave the diver stuck.** A row that reports a
 * permission and then does nothing when pressed is the dead-control shape §0.6 has already
 * recorded three times over. A browser, where `Linking.openSettings()` always rejects, never gets
 * here: the row is not pressed there at all (#140).
 */
function settingsUnreachable(): string {
  return t('settings.locationUnreachable');
}

/** One state's two lines, as KEYS: what the row's value column says, and the sentence under
 * it. Keys rather than words for `unnamedSite`'s reason (format/display.ts) — this table is a
 * module constant, so its strings would have been frozen in whatever language the app started
 * in. `locationRowText` below resolves a pair at render. */
interface LocationRowKeys {
  /** The trailing value — where the diver stands, in as few words as that takes. */
  readonly status: TranslationKey;
  /** Why that matters and what can be done about it, in the caption slot under the row. */
  readonly note: TranslationKey;
}

/** One state's two lines, resolved. */
interface LocationRowText {
  readonly status: string;
  readonly note: string;
}

/**
 * **What each of the five permission states says to a diver, and why five and not two.**
 *
 * §3 gives this row one job — "the row states the current status and takes them to the system
 * Settings app" — and `platform/locationPermission.ts` is the owner of what the status can be
 * (§4.1). This screen reads that vocabulary and does not re-derive it: a `Record` over
 * `LocationPermissionState` rather than a chain of comparisons, so a sixth state added there
 * cannot arrive here without a sentence (§4.1's "derive, or tie at compile time"), exactly as
 * `POSITION_REFUSAL_NOTES` ties the dive form to `POSITION_REFUSALS`.
 *
 * **Collapsing them into on/off is the defect the five states exist to prevent**, and each
 * pair below is a different thing to do next:
 *
 * - `undetermined` is not `denied`. Nobody has refused anything, so the honest line is that
 *   Ponor will ask — and iOS does not even list Location under an app it has never been asked
 *   for, so telling this diver to go and change a setting would send them to a page with no
 *   such row on it.
 * - `denied` is where the row earns its place. iOS spends its permission sheet **once ever**,
 *   so no tap inside the app can ever ask again, and the device's Settings is the only place
 *   the answer can change.
 * - `servicesOff` is not about this app at all. It outranks even a granted permission (that
 *   module's own ordering rule), and the switch that fixes it is the device's rather than
 *   Ponor's, so a line about allowing Ponor would be pointing at the wrong control.
 * - `unknown` is not a refusal. The query itself failed; asserting "you said no" would accuse
 *   the diver of something they may never have done.
 *
 * **A near-duplicate that is not one** (§4.1's "a deliberate near-duplicate names its
 * siblings"): `DiveFormScreen`'s `POSITION_REFUSAL_NOTES` also has sentences about denials
 * and about Location Services. They answer a different question — *why the tap you just made
 * produced no pin*, over `PositionRefusal`, which also covers a timeout and a fix too rough
 * to keep — and they end by inviting the next tap, because that row goes on asking. These
 * describe a standing state on a screen with nothing to retry, and the row itself is the way
 * to change it. Sharing them would mean one sentence trying to do both, and neither
 * vocabulary contains the other.
 */
const LOCATION_ROW_KEYS: Record<LocationPermissionState, LocationRowKeys> = {
  granted: { status: 'settings.locationGranted', note: 'settings.locationGrantedNote' },
  denied: { status: 'settings.locationDenied', note: 'settings.locationDeniedNote' },
  undetermined: {
    status: 'settings.locationUndetermined',
    note: 'settings.locationUndeterminedNote',
  },
  servicesOff: {
    status: 'settings.locationServicesOff',
    note: 'settings.locationServicesOffNote',
  },
  unknown: { status: 'settings.locationUnknown', note: 'settings.locationUnknownNote' },
};

/** One state's pair, in the diver's language. */
function locationRowText(state: LocationPermissionState): LocationRowText {
  const keys = LOCATION_ROW_KEYS[state];
  return { status: t(keys.status), note: t(keys.note) };
}

/**
 * Preferences (#163): the page Settings' *Units*, *Language*, *Dives before Ponor* and *Location
 * access* (DESIGN.md §3) became. Settings is a hub of rows that open pages, and these four are the
 * settings of the app itself rather than lists or acts, so they stand together under one row there
 * that says the units and the language in force. The rows are the form's rows (§0.6: "a field is
 * a row, label leading, value trailing"), through the same two components the dive form uses —
 * `OptionChips` and `FormField` — and each still writes through `db/settings.ts` and never touches
 * the `settings` row directly: that module owns the keys, the coercion and the upsert, so the read
 * and the write cannot disagree.
 *
 * **A `FormPage` for the one text field, *Dives before Ponor*:** a number pad, which nothing else
 * on the page would close (#154). A tap on *Metric* while it is open lands on *Metric*, and a tap
 * on the background closes the keyboard and blurs the field, which is what runs `settleCount`
 * below. The way out rides in its `top`, as it does on the account page. The page's title already
 * says *Preferences*, and *Location access* says what its row is, so no *Location* heading is
 * drawn above it.
 */
export default function PreferencesScreen() {
  // Re-renders the page when the language changes, which this page both shows and changes: it is
  // the page that must repaint the instant the chip is pressed.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  // Both live reads, so this screen shows what is actually stored rather than what it last
  // wrote — the same discipline DivesScreen keeps with `useDives()`. A write below is never
  // read back from its own return value.
  const units = useUnitSystem();
  // §3's language, as the diver's PREFERENCE rather than as the resolved language — the chips
  // below have to be able to show *Device* as the selected one, which a resolved `'cs'` cannot
  // say (db/useLanguage.ts). Applying it is `LanguageSync`'s job, not this screen's: this row
  // writes the setting and reads it back through the same live query every other screen sees,
  // exactly as *Units* does.
  const language = useLanguagePreference();
  // `resolved` alongside the count for the reason that hook's own field states: `count` reads 0
  // before the read answers, which is indistinguishable from a diver who genuinely has none —
  // and this is the one screen where that 0 is not merely shown but typed over.
  const { count: divesBefore, resolved: divesBeforeResolved } = useDivesBefore();
  // The text the stored count reads as, in one place, because two things restore the field from
  // it — the reseed gate below and `settleCount` — and they must not disagree about what an
  // unknown count looks like. `''` covers all three ways there is nothing to show: a read that
  // has not answered, a stored value that could not be read (`null`), and the two together.
  // The row's `0` placeholder then says what belongs there without asserting a value (§0.6).
  const storedCountText = () =>
    !divesBeforeResolved || divesBefore === null ? '' : String(divesBefore);

  const [unitsError, setUnitsError] = useState<string | null>(null);
  const [languageError, setLanguageError] = useState<string | null>(null);
  const [countError, setCountError] = useState<string | null>(null);
  // The `dives_before` field's own text, which is NOT the stored value: a diver mid-edit has
  // typed something that may not be a count yet ("", "2" on the way to "24"), and the field
  // has to show that rather than snapping to whatever is currently in the database.
  const [countText, setCountText] = useState('');
  /**
   * Whether the diver has typed into the count field at all. It is what stops the reseed below
   * replacing their text when a late answer arrives, and it is this page's own mechanism —
   * an explicit flag, because this row has neither of the two things the other seeded screens
   * lean on.
   *
   * **Two screens hold a draft over an asynchronous read, and they protect it by
   * DIFFERENT mechanisms** (§4.1's "a deliberate near-duplicate names its siblings"). They are
   * not one rule written three times, and unifying them would be its own bug — each one has
   * a different thing available to compare:
   *
   * - `DiveFormScreen`: **react-hook-form's `resetOptions.keepDirtyValues`** does the
   *   protecting. Its `SeedState.typed` does NOT — that set only suppresses §0.6's carried marks
   *   (see its own docblock). The form library knows which fields the diver moved, so nothing
   *   here has to.
   * - Here: **this flag.** There is no form library on this row, and no source identity to
   *   compare either — the stored count IS the value, so "has the answer changed" and "is this
   *   what the diver typed" cannot be told apart by comparing anything. Something has to
   *   remember the gesture, so this does.
   *
   * The principle both serve is the same: a diver's half-typed
   * edit must not be overwritten mid-keystroke.
   *
   * Cleared by `settleCount`, and only there — see it for why a discarded draft has nothing left
   * to protect. Sticky everywhere else because `setDivesBefore` (below) is this row's only
   * writer and it is this field's own keystrokes, so a reseed after the diver's own write could
   * only ever restore the text they just typed.
   */
  const [countTyped, setCountTyped] = useState(false);
  // What `countText` was last seeded from. Compared as a scalar and adjusted during render
  // rather than in an Effect, which is React's own documented pattern for this and is what
  // `DiveFormScreen`'s reseed gate already does; `undefined` is "never seeded", distinct from a
  // stored `null` (unreadable) and from 0.
  //
  // **Both extra conditions are M1f, and between them they close a defect that DESTROYED a
  // diver's input rather than merely asserting something false.** `useDivesBefore` reported 0
  // before the read had answered, indistinguishable from a diver who never answered the
  // onboarding question — so this gate seeded the field with a `0` nobody had entered, and then
  // fired again when the real value landed and replaced whatever had been typed over it.
  // Silently, with no error and nothing on screen to say so, and §2.5 makes this row the offset
  // every dive number in the logbook is computed from, so it is not a display detail.
  //
  // `divesBeforeResolved` is what stops the false seed: until the read answers there is nothing
  // to seed FROM, and the row shows its `0` placeholder instead, which says what belongs there
  // without claiming it is the value (§0.6). `countTyped` is what stops the destruction, and it
  // is needed on its own — without it the first real answer still lands on top of anything typed
  // while waiting, and the wait is exactly what §7's sync makes longer.
  //
  // It must still reseed in the two cases it exists for, and it does: a diver who has typed
  // nothing gets the real value the moment it arrives (`countTyped` false), and a diver who
  // changes the count writes it themselves through `editCount`.
  const [seededFrom, setSeededFrom] = useState<number | null | undefined>(undefined);
  if (divesBeforeResolved && !countTyped && seededFrom !== divesBefore) {
    setSeededFrom(divesBefore);
    setCountText(storedCountText());
    // A reseed means the database's own answer changed; whatever the last write said about
    // itself is stale.
    setCountError(null);
  }

  const chooseUnits = (value: UnitSystem | '') => {
    // `OptionChips` reports `''` when the diver presses the chip that is already selected —
    // its way of saying "clear this field". A unit system has no cleared state (`readUnitSystem`
    // degrades an absent or unreadable row to metric rather than to nothing), so that press
    // leaves the choice exactly where it is. See that component's `onChange` for why the
    // caller absorbs this rather than the component growing a mode.
    if (value === '') return;
    setUnitsError(null);
    setUnitSystem(db, value).catch(() => setUnitsError(saveFailed()));
  };

  const chooseLanguage = (value: LanguagePreference | '') => {
    // `''` is `OptionChips`' "clear this field", and this row has no cleared state for the
    // reason *Units* has none: `readLanguage` degrades an absent row to `'system'`, which is
    // itself one of the three chips, so pressing the selected chip leaves the choice alone.
    if (value === '') return;
    setLanguageError(null);
    setLanguage(db, value).catch(() => setLanguageError(saveFailed()));
  };

  const editCount = (text: string) => {
    setCountText(text);
    // From here on the field holds the diver's own text, and no later answer from the database
    // may replace it — see `countTyped` above for the rule and for the two screens that already
    // state it. Set on every keystroke, including the ones that are not yet a count, because a
    // diver halfway through "247" has typed just as surely as one who finished.
    setCountTyped(true);
    const parsed = parseDiveCount(text);
    if (!isDiveCount(parsed)) {
      // Nothing is written for text that is not yet a count, and the row keeps whatever it
      // held. A cleared field is the ordinary case here — a diver retyping 247 passes
      // through "" — so it is not an error worth shouting about until they leave the row;
      // `settleCount` below is what resolves it either way.
      setCountError(null);
      return;
    }
    setCountError(null);
    // §2.5: this offsets every dive number in the logbook, so the whole list renumbers as
    // soon as the write lands. That is the intended behaviour and it is visible immediately
    // — `useDives()` reads this same row through the same live query.
    setDivesBefore(db, parsed).catch(() => setCountError(saveFailed()));
  };

  // Leaving the field is where a half-typed or unusable value is resolved: the text goes
  // back to what is actually stored, so the row can never sit showing a number the logbook
  // is not numbered from. Restoring silently would hide the fact that nothing was saved,
  // hence the note — except for a simply-empty field, which is what retyping looks like and
  // says nothing about the diver's intent.
  const settleCount = () => {
    // A valid count returns early, and `countTyped` stays set with it: that value is the
    // diver's, `editCount` has already written it, and it must keep winning over any later
    // answer from the database.
    if (isDiveCount(parseDiveCount(countText))) return;
    if (countText.trim() !== '') setCountError(t('settings.divesBeforeInvalid'));
    // Past here the draft is being DISCARDED — the text was not a count and nothing was saved —
    // so there is no draft left for `countTyped` to protect, and leaving it set would make this
    // field permanently unfillable: a diver who typed something unusable before the read
    // answered would be left with an empty row the real value could never afterwards reach.
    setCountTyped(false);
    // Through the same `storedCountText` the reseed uses, so an unusable entry left before the
    // read has answered restores to an empty row rather than to a `0` nothing has read.
    setCountText(storedCountText());
  };

  // §3's location access. `null` is "not read yet" and is a third thing beside the five
  // states, never one of them — see `locationUnread`.
  const [permission, setPermission] = useState<LocationPermissionState | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  /**
   * **Reading the permission, which must never ask for it.** §3: "Reading the status must not
   * request it: those are two operations and a settings row that prompts merely by being
   * looked at is a worse offence than the dead tap it fixes." `platform/locationPermission.ts`
   * is built to that — `locationPermission()` never raises a sheet and
   * `requestLocationPermission()` is the half this screen must not touch at all, because iOS
   * spends its one sheet on whoever asks first and a diver merely opening this page would spend
   * it on a row they were reading.
   *
   * No `catch`. That module answers `unknown` on every failure of its own (its whole reason
   * for having a fifth state), so a rejection here is not a case this screen can be in — and
   * §10 declines a guard nothing could ever catch failing rather than banking it.
   */
  const readPermission = useCallback(() => {
    void locationPermission().then(setPermission);
  }, []);
  useEffect(() => {
    readPermission();
  }, [readPermission]);
  /**
   * **And re-reading it when the diver comes back, which is the whole point of the row.**
   *
   * They press it, change the switch in the system Settings app, and return — to a row still
   * showing the old answer unless something looks again. On a phone nothing else can tell us: the
   * change happens in another app, so there is no event in this one, and the permission module caches
   * nothing precisely so that a fresh read is the truth. In a browser the switch is in the address bar
   * and the page never leaves, so there the change itself is heard (`useLocationAccessChange`, #209).
   *
   * `hooks/useForegroundReturn.ts` is §7.5's own foreground trigger, moved out of
   * `cloud/syncTriggers.tsx` when this became its second caller (M2m) rather than rewritten
   * here — the "a return is a transition, not an event" rule is subtle enough that two copies
   * would have drifted, which is §4.1's defining defect.
   */
  useForegroundReturn(readPermission);
  useLocationAccessChange(readPermission);

  /**
   * The one thing the row does, and on a phone the only place the answer can change (§3).
   *
   * `expo-linking`'s `openSettings` rather than `react-native`'s: on a device it *is* the same
   * call — expo delegates straight to `Linking.openSettings()` — and where the platform has no
   * such thing it rejects, where react-native-web simply does not define the function. A promise
   * this screen can answer, in place of a crash it cannot.
   */
  const openDeviceSettings = () => {
    // Cleared at the start of the attempt, exactly as the form's own refusal note is, so the
    // sentence stands for as long as it is still true and no longer.
    setLocationError(null);
    void Linking.openSettings().catch(() => setLocationError(settingsUnreachable()));
  };
  // `null` until the read answers, which is what keeps the row from stating an answer it does
  // not have.
  const locationText = permission === null ? null : locationRowText(permission);
  // **A browser has nothing to press here** (#140): a page cannot open the browser's settings, and
  // ↗ would promise that it leaves Ponor (§0.6). The note under the row says where to change it.
  const opensSettings = Platform.OS !== 'web';
  const locationRow = (
    <View style={[styles.formFieldRow, styles.settingsValueRow]}>
      <Text style={styles.formFieldLabel}>{locationLabel()}</Text>
      {/* Value and ↗ travel together, so the mark stands 10 pt after the value (#5), and
          together they move under the label when they do not fit beside it (`settingsValueRow`). */}
      <View style={[styles.settingsValueEnd, styles.settingsValueEndWrap]}>
        <Text
          style={[
            locationText === null ? styles.settingsLocationStatusUnread : styles.settingsLocationStatus,
            styles.settingsValueText,
          ]}
        >
          {locationText?.status ?? locationUnread()}
        </Text>
        {opensSettings && <RowMark kind="out" scheme={scheme} />}
      </View>
    </View>
  );

  return (
    <FormPage
      scheme={scheme}
      top={<BackControl styles={styles} />}
      scrollStyle={styles.settingsScroll}
      // **The last row's clearance is the device's** (M1h — `screenBottomInset`, theme/styles.ts): this
      // scroll runs to the bottom of the display, and the 40 pt `settingsContent` carries alone is 43
      // short of what a device with a home indicator reports. The form's copy keeps its constant and is
      // right to: its scroll stops at a footer, which spends the inset itself.
      contentStyle={[styles.settingsContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
    >
      <Text style={styles.settingsHeading}>{t('settings.preferences')}</Text>

      <View>
        <OptionChips
          label={t('settings.units')}
          value={units}
          options={UNIT_SYSTEMS}
          displayLabel={formatUnitSystem}
          onChange={chooseUnits}
          scheme={scheme}
        />
        {unitsError !== null && (
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>{unitsError}</Text>
          </View>
        )}
      </View>

      {/* §3's **language**, listed there in the same breath as units and drawn as its own
          row for that reason: it is a setting about the app, so it takes the form's row
          (§0.6) and the same `OptionChips` *Units* uses.

          **Three chips, not two.** §3 makes the device's locale the default, so *Device* is
          a real answer and not the absence of one — a two-chip row would have to express it
          by having nothing selected, which reads as a setting that failed to load, or by
          hiding it behind pressing the selected chip, which is the hidden affordance §0.6
          has already rejected twice.

          **`English` and `Čeština` are not translated, and that is the row's one rule**
          (`languageLabel`, src/i18n): a diver who has landed in a language they cannot read
          has to be able to find their way out of it, and a Czech screen offering
          *Angličtina* is no help at all to somebody who does not read Czech. */}
      <View>
        <OptionChips
          label={t('settings.language')}
          value={language}
          options={LANGUAGE_PREFERENCES}
          displayLabel={languageLabel}
          onChange={chooseLanguage}
          scheme={scheme}
        />
        {languageError !== null && (
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>{languageError}</Text>
          </View>
        )}
      </View>

      <View>
        <FormField
          label={t('settings.divesBefore')}
          value={countText}
          onChange={editCount}
          onBlur={settleCount}
          scheme={scheme}
          // A whole count of dives, so no separator key — the same reasoning `FormField`'s
          // own `keyboardType` records for a cylinder count, and the same reason
          // `parseDiveCount` accepts decimal digits and nothing else.
          keyboardType="number-pad"
          // §0.6: "Figures in mono, names in sans." A dive count is a figure.
          mono
          placeholder="0"
        />
        <View style={styles.settingsCaption}>
          <Text style={styles.settingsCaptionText}>{t('settings.divesBeforeNote')}</Text>
          {divesBefore === null && (
            // The one case `useDivesBefore` reports rather than degrading: the stored value
            // is present and is not a count, which would otherwise misnumber the whole
            // logbook by the diver's entire history with nothing on screen to say so. This
            // is the screen where that is fixable, so it says so here and nowhere else.
            <Text style={styles.settingsCaptionText}>{t('settings.divesBeforeUnreadable')}</Text>
          )}
          {countError !== null && <Text style={styles.settingsCaptionText}>{countError}</Text>}
        </View>
      </View>

      {/* §3's **location access**, last of the page's four rows, in the order §3 lists them.

          **A row, not a new idiom** (§0.6) — the label leading and muted like *Units*' own,
          the value trailing, the hairline on the top edge that `formField` draws, and the
          48 dp floor `formFieldRow` carries (§0.5). It is a setting about the app that
          happens to be set somewhere else, so it takes the setting's muted label rather than
          the full ink a destination's name wears (the hub's rows, `settingsAccountLabel`): that
          row has no value of its own to say, and this one holds one. **It ends in ↗, not ›**
          — §0.6's mark table: › says a press opens a page of the app, and this one leaves it
          for the device's Settings; the chevron is spent on in-place disclosure alone. **In a
          browser it wears no mark and takes no press** (#140): the same row, a fact to read.

          It announces `label: value` rather than "Open Settings", which is the other shape
          the hub's pressable rows use. The difference is what a diver needs from it:
          a hub row says where it goes (and a word of what is there), and this row's whole
          reason to exist is the answer it carries. The caption below says what a press does, in
          the diver's own words rather than in a control's.

          **No heading of its own** (#163). On Settings a *Location* section (M3n) kept the control
          from reading as part of whatever sat above it; here the row says what it is, and a heading
          over a single row would be the label written twice. */}
      <View>
        {opensSettings ? (
          <Pressable
            style={pressedStyle(styles, 'row', styles.formField)}
            onPress={openDeviceSettings}
            accessibilityRole="button"
            accessibilityLabel={t('settings.locationRow', {
              label: locationLabel(),
              status: locationText?.status ?? locationUnread(),
            })}
          >
            {locationRow}
          </Pressable>
        ) : (
          <View style={styles.formField}>{locationRow}</View>
        )}
        {(locationText !== null || locationError !== null) && (
          <View style={styles.settingsCaption}>
            {locationText !== null && <Text style={styles.settingsCaptionText}>{locationText.note}</Text>}
            {locationError !== null && <Text style={styles.settingsCaptionText}>{locationError}</Text>}
          </View>
        )}
      </View>
    </FormPage>
  );
}
