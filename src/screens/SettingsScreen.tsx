import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountOfferCard } from '../components/AccountOfferCard';
import { GearGlyph } from '../components/ConditionIcon';
import { FormField } from '../components/FormField';
import { OptionChips } from '../components/OptionChips';
import { OutlinePill, PillRow } from '../components/OutlinePill';
import { RowMark } from '../components/RowMark';
import {
  deleteAccount,
  startOver,
  type DeleteAccountOutcome,
  type StartOverOutcome,
} from '../cloud/auth';
import { currentUserId } from '../cloud/currentUser';
import { localLogbook } from '../cloud/localLogbook';
import { cloud } from '../cloud/supabase';
import { offersAccount } from '../cloud/accountOffer';
import { useAuthSession } from '../cloud/useAuthSession';
import { useIsAdmin } from '../hooks/useIsAdmin';
import { db } from '../db/client';
import { readExportSource } from '../db/exportSource';
import { importFiles, type ImportOutcome } from '../db/importDives';
import { parseDiveCount, setDivesBefore, setLanguage, setUnitSystem } from '../db/settings';
import { useCertifications } from '../db/useCertifications';
import { useGearItems, useGearUse } from '../db/useGearItems';
import { useDivesBefore } from '../db/useDivesBefore';
import { useLanguagePreference } from '../db/useLanguage';
import { useUnitSystem } from '../db/useUnitSystem';
import { certificationExpiry } from '../domain/certifications';
import { csvExport, jsonExport, type ExportFile, type ExportSource } from '../domain/dataExport';
import { todayCalendarDate } from '../domain/datetime';
import { isDiveCount } from '../domain/diveNumber';
import { importerLabels } from '../domain/import/registry';
import { SUPPORT_EMAIL } from '../domain/support';
import { gearLabel, gearTypeOf, offeredGear, type GearUse } from '../domain/gear';
import { type Certification, type GearItem } from '../domain/types';
import {
  certificationLabel,
  formatCertificationSummary,
  formatUnitSystem,
} from '../format/display';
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
import { confirmDestructive } from '../platform/confirmDestructive';
import { mailtoUrl, openContactUrl } from '../platform/openContact';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { pickImportFiles } from '../platform/pickImportFiles';
import { shareTextFile } from '../platform/shareFile';
import { certificationsUnreadable } from './CertificationScreen';
import { resolveScheme } from '../theme/resolve';
import { pressedStyle } from '../theme/pressed';
import { makeStyles, screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** Shown when a settings write rejects. §1's "never block a save" cuts both ways, and this
 * is the other one: a diver who changes a setting and is not told the change failed is
 * looking at a screen that lies to them the next time they open it. */
function saveFailed(): string {
  return t('settings.saveFailed');
}

/**
 * **What a diver reads before §7.4's other two destructive acts** — held as functions rather
 * than inline for `signOutTitle`/`signOutBody`'s own reason (AccountScreen.tsx): a test asserts
 * on the same strings the diver reads, rather than on a substring somebody retyped.
 *
 * Each body says **what goes, what stays, and that there is no way back**, in that order.
 * `account.signOutBody` established the shape and the reason — loss first, reassurance second,
 * "because a diver who reads only the first sentence must not be reassured out of noticing it"
 * — and these two have less to reassure with: a start over keeps the account and nothing else,
 * and a deletion keeps nothing at all.
 *
 * **The deletion body states §5's permanence out loud**: the sites a departed diver contributed
 * "become editable by nobody through the app — including the same person signing up again". It
 * is the surprising half, it is irreversible by anyone, and afterwards there is no account left
 * to be told it in.
 */
export function startOverTitle(): string {
  return t('settings.startOverTitle');
}
export function startOverBody(): string {
  return t('settings.startOverBody');
}
export function deleteAccountTitle(): string {
  return t('settings.deleteAccountTitle');
}
export function deleteAccountBody(): string {
  return t('settings.deleteAccountBody');
}

/**
 * **What is said to a diver who no longer has an account**, from the two counts
 * `delete_account` returns.
 *
 * §7.4's adoption sentence is the shape: a statement about what already happened, in the past
 * tense, with nothing to dismiss and nothing gated behind it. And it is the same rule about
 * nought — a count of zero is a true sentence about nothing, so the line is **absent** rather
 * than reading "0 dive sites you added stay in the community catalogue".
 *
 * **Three sentences rather than one**, because Czech governs both nouns from their own counts
 * (§0.5, and `account.adopted`'s note): *lokalita* is feminine and *centrum* is neuter, so one
 * interpolated sentence would need one plural rule to serve two declensions. i18next picks each
 * form, so nothing here compares a count with 1.
 */
export function accountDeletedSentences(sitesKept: number, centresKept: number): string[] {
  const said = [t('settings.accountDeleted')];
  if (sitesKept > 0) said.push(t('settings.accountDeletedSites', { count: sitesKept }));
  if (centresKept > 0) said.push(t('settings.accountDeletedCentres', { count: centresKept }));
  return said;
}

/** Which of the two acts is running, or `null` for neither — one value rather than a boolean
 * each, for `ExportKind`'s own reason one section up: two of these at once is not a state this
 * screen has, and they touch the same rows. */
type DestructiveAct = 'startOver' | 'deleteAccount';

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
 * recorded three times over — and there is one platform where this is not hypothetical, since
 * a browser has no per-app settings page for a page to open (`Linking.openSettings()` rejects
 * on web; §9 keeps the browser a testing target, which is a reason for it to say so rather
 * than a reason to crash in it).
 */
function settingsUnreachable(): string {
  return t('settings.locationUnreachable');
}

/**
 * **Which of §8's two files a press asks for**, and everything that differs between them.
 *
 * A `Record` keyed by the union rather than a pair of handlers or an `if`, on
 * `LOCATION_ROW_KEYS`' own reasoning one screen-section down: a third file added to
 * `domain/dataExport.ts` cannot arrive here without a row label, because TypeScript requires
 * every member. §4.1's "derive, or tie at compile time".
 *
 * The screen decides *which unit system* and hands it over — it never asks a formatter to look
 * one up (`format/display.ts`'s own rule, kept here for the same reason). What it does not
 * decide is anything about the files themselves: what goes in them, what the columns are called
 * and which of the two carries the diver's units all belong to `domain/dataExport.ts`.
 */
type ExportKind = 'csv' | 'json';

/** Help's address, checked once: a constant that passes `mailtoUrl` always does. */
const supportHref = mailtoUrl(SUPPORT_EMAIL);

const EXPORT_KINDS: Record<
  ExportKind,
  { readonly label: TranslationKey; readonly build: (source: ExportSource, system: UnitSystem) => ExportFile }
> = {
  csv: { label: 'settings.exportCsv', build: csvExport },
  json: { label: 'settings.exportJson', build: (source) => jsonExport(source) },
};

/** One failed *file*'s reason, read off `ImportOutcome` rather than retyped here — `EXPORT_KINDS`
 * above ties a UI table to a domain union the same way, for the same reason: a fourth reason
 * added to `db/importDives.ts` cannot leave this `Record` incomplete without TypeScript saying
 * so. */
type ImportFailureReason = ImportOutcome['failed'][number]['reason'];

/**
 * **Which sentence each import failure reason gets.** `db/importDives.ts`'s own docblock on
 * `ImportOutcome['failed']` is the reason there are three rather than one: an unrecognised file
 * is a diver's fixable mistake, an unreadable one is the file's own fault, and an unwritable one
 * is this device's — three different things to read, not one failure with a footnote.
 *
 * Ordered below from the diver's own mistake to this device's, which `runImport` reports them
 * in for the same reason `db/importDives.ts` lists them in that order: it is also the order a
 * diver can act on them in, from "pick a different file" down to "nothing to do but retry".
 */
const IMPORT_FAILURE_KEYS: Record<ImportFailureReason, TranslationKey> = {
  unrecognised: 'settings.importUnrecognised',
  unreadable: 'settings.importFailed',
  unwritable: 'settings.importUnwritable',
};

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
 * One certification: what it is called (`certificationLabel`), and what its number and dates
 * say (`formatCertificationSummary`) — both from `format/display.ts`, the module §4.1 makes
 * the one owner of turning a stored value into diver-facing text.
 *
 * **One grammar for the wallet's rows**: the whole row opens the editor, the
 * row carries no delete (that sits at the end of the editor, behind a deliberate reach), and
 * the name takes full `fg` where a setting's label is muted, because it is the diver's own
 * data. §3 lists both under Settings and §0.6 gives them one grammar; a second kind of row for
 * another list would be exactly the extra vocabulary §0.6 exists to prevent.
 *
 * **The expiry is a fact and not a nudge.** A card past its date reads `expired 3 Mar 2024` in
 * the summary and nothing else changes — no colour (§0.1 spends hue on depth alone), no icon,
 * no banner. §3 gives *currency* and its refresher sentence to the **Stats** screen, which is
 * where a sentence telling a diver to go and do something belongs; a wallet is a record of
 * what they hold. `today` is passed in rather than read here so this component stays a pure
 * function of its props (`useUnitSystem`'s rule) and a test can put the clock where it likes.
 *
 * The summary is omitted rather than shown as a dash when there is nothing to say, 
 * an empty second line under a name reads as a
 * value that failed to load.
 */
function CertificationRow({
  certification,
  today,
  scheme,
  styles,
}: {
  certification: Certification;
  today: string;
  scheme: ColorScheme;
  styles: Styles;
}) {
  const summary = formatCertificationSummary(
    certification,
    certificationExpiry(certification.expiresOn, today),
  );
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      // Absolute and interpolated, for the reason `DivesScreen`'s own `openDive` records: expo-router's typed
      // routes check an absolute path against the routes that exist on disk, where a relative
      // one is resolved at runtime and checked against nothing at all.
      onPress={() => router.push(`/certification/${certification.id}`)}
      accessibilityRole="button"
      // Says what pressing it does, not merely what it is called — the same
      // shape every pressable row on this screen uses.
      accessibilityLabel={t('settings.editCertification', {
        name: certificationLabel(certification),
      })}
    >
      {/* The › is the row's last child and the row centres it (#5), as iOS does. */}
      <View style={styles.settingsMarkedRow}>
        <View style={styles.settingsGearText}>
          <View style={styles.formFieldRow}>
            <Text style={styles.settingsCertificationName}>{certificationLabel(certification)}</Text>
          </View>
          {summary !== null && <Text style={styles.settingsCertificationSummary}>{summary}</Text>}
        </View>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}

/**
 * One item of the diver's gear (#58): its type's drawing, its name, and its type with how many logged
 * dives it has been on. `CertificationRow`'s grammar — the whole row opens the page, which holds
 * every action — with the drawing leading.
 *
 * **`use` is null when the dives could not be counted**, and the second line is then the
 * type alone: a zero would claim the item has never been used, which nobody has checked.
 *
 * **A retired item's name is in muted ink** (the spec's *Retired · n* fold: "it lists the retired
 * items in muted ink"), the ink its drawing wears with it (a live item's drawing is in the
 * name's full ink), so the row reads as one quiet line under the live ones. Ink is the only lever §0.6 leaves: no hue (§0.1), no new mark.
 */
function GearRow({
  item,
  use,
  scheme,
  styles,
}: {
  item: GearItem;
  use: GearUse | null;
  scheme: ColorScheme;
  styles: Styles;
}) {
  const type = t(`vocabulary.gearType.${gearTypeOf(item)}`);
  const meta = use === null ? type : t('settings.gearDives', { type, count: use.dives });
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.settingsGearRow)}
      onPress={() => router.push(`/gear/${item.id}`)}
      accessibilityRole="button"
      accessibilityLabel={t('settings.editGear', { name: gearLabel(item) })}
    >
      <GearGlyph type={item.type} scheme={scheme} retired={item.retiredAt !== null} />
      <View style={styles.settingsGearText}>
        <Text style={item.retiredAt === null ? styles.settingsGearName : styles.settingsGearNameRetired}>
          {gearLabel(item)}
        </Text>
        <Text style={styles.settingsGearMeta}>{meta}</Text>
      </View>
      {/* 10 after the words, not 22: the row's own gap taken back (#5). */}
      <View style={styles.rowMarkAfterGap}>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}

/**
 * The Settings screen (DESIGN.md §3), at route `/settings` via a thin re-export in
 * `src/app/(tabs)/settings.tsx` — this file lives outside expo-router's swept `src/app/`
 * tree for the reason `DivesScreen.tsx` records: a test colocated with a route would be
 * bundled into the app.
 *
 * **Two settings, one list, one report and one destination, and §3 lists more on purpose.**
 * The certification wallet, data export and delete-account all belong to M3, and all three have
 * now landed — the last of them bringing §7.4's *start over* with it, since the two acts are
 * one decision and §3's own ordering (export, then deletion) is what makes offering them here
 * right. §3's **account & sync** arrived in M2e as the last item below — a row that opens
 * `/account` and writes nothing itself, which is this screen's second navigation row. Since issue
 * #24 a guest gets the offer card at the top of this screen instead, and the empty logbook carries
 * the same card, so this row is one of the account screen's ways in rather than the only one.
 * §3's **location access** arrived in M2m, between the two: it writes nothing either, and what it
 * opens is not a screen of ours but the device's own Settings app, which §3 makes the only place
 * its answer can change.
 *
 * §3 listed a **"Fields I use"** screen here until M1i dropped it: §2.2's collapse rule
 * already hides a group nobody fills, and a carried field that keeps one open can be
 * cleared. It is on §9's shelf with the signal that would bring it back, so its absence
 * below is a decision rather than a milestone boundary:
 *
 * - **Units** (§3's m/ft · bar/psi · °C/°F · kg/lb). `format/units.ts` owns the system and
 *   its four pairs (§4.1), so the options here are `UNIT_SYSTEMS` itself rather than a
 *   second list of the same two words — §4.1's "derive, or tie at compile time". A third
 *   system added there appears here on its own.
 * - **Language** (§3, M3g), on the same terms: the options are `LANGUAGE_PREFERENCES` itself
 *   (src/i18n) and the words come from `languageLabel` there, so this screen offers exactly
 *   the languages the app has and names none of them itself.
 * - **`dives_before`** (§2.5: "asked once at onboarding, editable in settings any time").
 *
 * Beyond them is §3's **location access**, which is neither a setting nor a list: it is the one
 * row on this screen that only *reports*. The value belongs to the operating system, this
 * screen cannot write it and must not even ask for it — see `LOCATION_ROW_KEYS` above for the
 * five answers it can report and for why the row exists at all.
 *
 * **Both settings write through `db/settings.ts` and never touch the `settings` row
 * directly.** That module owns the two keys, the coercion and the upsert, and it owns them
 * precisely so the read and the write cannot disagree: `readUnitSystem` only ever sees
 * strings `setUnitSystem` wrote, and `readDivesBefore`'s "anything that is not decimal digits
 * is corruption" reasoning only holds while `setDivesBefore` is the one writer. A screen
 * writing `units` itself would be the second writer that reasoning assumes does not exist.
 *
 * **The rows are the form's rows** (§0.6: "a field is a row, label leading, value
 * trailing"), through the same two components the dive form uses — `OptionChips` and
 * `FormField`. Settings is a column of fields about the app rather than about a dive, and
 * inventing a third vocabulary for the same objects is what §0.6's own form section exists
 * to stop.
 */
export default function SettingsScreen() {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  // §3's language, read as a subscription (src/i18n): this screen both shows the setting and
  // is the screen that changes it, so it is the one that must repaint the instant it does.
  useT();
  // How far down this screen's content begins, from the device rather than from a constant
  // (`screenTopInset`, theme/styles.ts — the app's one owner of that rule). The reported
  // defect: with the sheet's old flat 48, "Settings" sat at 56.3 pt on an iPhone 17 Pro,
  // above the 62 pt line the Dives capsule and iOS 26's own apps both use, i.e. inside the
  // safe area and crowding the Dynamic Island.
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
  // §3's certification wallet (M3b), from its own hook so that a failed read of this list
  // cannot blank anything else on the screen.
  const {
    certifications,
    error: certificationsError,
    resolved: certificationsResolved,
  } = useCertifications();
  /**
   * What day it is where the diver is, read once per render and handed down.
   *
   * `todayCalendarDate` (domain/datetime.ts) owns that question — §4.1 — and it is asked HERE
   * rather than inside `CertificationRow` so every row of the wallet is judged against one
   * day. Asked per row, a wallet rendered across local midnight could report two cards with
   * the same expiry differently, which is the kind of thing nobody would ever reproduce.
   *
   * It is also what keeps `CertificationRow` a pure function of its props (`useUnitSystem`'s
   * rule), so a test can put the clock wherever it needs it without mocking a module.
   */
  const today = todayCalendarDate();

  // The diver's own gear (#58), the wallet's two-hook shape for its reason: a failed read of the
  // list, or of the dives counted against it, blanks nothing else here. Retired items sit behind
  // their own row, closed until asked for.
  const { items: gearItems, error: gearError, resolved: gearResolved } = useGearItems();
  const { use: gearUse, resolved: gearUseResolved, error: gearUseError } = useGearUse();
  const gearCounted = gearUseResolved && gearUseError === undefined;
  /** An item's figures for its row, or null when the dives could not be counted (`GearRow`). */
  const gearUseOf = (item: GearItem): GearUse | null =>
    gearCounted ? (gearUse.get(item.id) ?? { dives: 0 }) : null;
  const [retiredGearShown, setRetiredGearShown] = useState(false);
  const liveGear = offeredGear(gearItems);
  const retiredGear = gearItems.filter((item) => item.retiredAt !== null);

  const [unitsError, setUnitsError] = useState<string | null>(null);
  const [languageError, setLanguageError] = useState<string | null>(null);
  const [countError, setCountError] = useState<string | null>(null);
  // The `dives_before` field's own text, which is NOT the stored value: a diver mid-edit has
  // typed something that may not be a count yet ("", "2" on the way to "24"), and the field
  // has to show that rather than snapping to whatever is currently in the database.
  const [countText, setCountText] = useState('');
  /**
   * Whether the diver has typed into the count field at all. It is what stops the reseed below
   * replacing their text when a late answer arrives, and it is this screen's own mechanism —
   * an explicit flag, because this row has neither of the two things the other seeded screens
   * lean on.
   *
   * **Two screens hold a draft over an asynchronous read, and they protect it by
   * DIFFERENT mechanisms** (§4.1's "a deliberate near-duplicate names its siblings"). They are
   * not one rule written three times, and unifying them would be its own bug — each screen has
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
   * spends its one sheet on whoever asks first and a diver merely opening Settings would spend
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
   * showing the old answer unless something looks again. Nothing else can tell us: the change
   * happens in another app, so there is no event in this one, and the permission module caches
   * nothing precisely so that a fresh read is the truth.
   *
   * `hooks/useForegroundReturn.ts` is §7.5's own foreground trigger, moved out of
   * `cloud/syncTriggers.tsx` when this became its second caller (M2m) rather than rewritten
   * here — the "a return is a transition, not an event" rule is subtle enough that two copies
   * would have drifted, which is §4.1's defining defect.
   */
  useForegroundReturn(readPermission);

  /**
   * The one thing the row does, and the only place the answer can change (§3).
   *
   * `expo-linking`'s `openSettings` rather than `react-native`'s: on a device it *is* the same
   * call — expo delegates straight to `Linking.openSettings()` — and where the platform has no
   * such thing it rejects, where react-native-web simply does not define the function and the
   * press would die as a `TypeError` inside the handler. A promise this screen can answer, in
   * place of a crash it cannot.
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

  /**
   * §3's **data export** (M3i). Which file is being prepared, or `null` for none — one value
   * rather than a boolean per pill, because two exports at once is not a state this screen has:
   * they read the same tables and would race each other's file names.
   */
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  /**
   * **Reads the logbook, builds one file, and hands it to the share sheet.**
   *
   * Three things about it are rules rather than plumbing.
   *
   * **Nothing is caught in the middle.** `readExportSource` fails as a whole (its own docblock
   * says why), the build cannot half-succeed, and `shareTextFile` deletes what it wrote if the
   * write failed — so every failure lands in the one `catch` below and the diver is told
   * nothing was written. **A partial export that looks complete is the worst outcome available
   * here**, because a diver keeps it and discards the original, and the way to not produce one
   * is to have no path that reports success over less than everything.
   *
   * **Sharing being unavailable is not a failure**, and it gets its own sentence. §9 keeps the
   * browser a testing target and `expo-sharing` there is `navigator.share`, which most desktop
   * browsers do not have — a pill that silently did nothing on that platform is the dead-control
   * shape §0.6 has recorded three times over.
   *
   * **It never blocks the screen** (§1). The reads are asynchronous, the state change is what
   * puts *Preparing…* after the pill, and a second press while one is in flight is ignored rather
   * than queued — an export is idempotent and re-pressing it buys nothing but two share sheets.
   */
  /**
   * §7.4's other two destructive acts (M3j), and **the whole block is gated on there being an
   * account** — see the JSX below for why "nothing" is the answer for a guest.
   *
   * **This screen now reads the session, which reverses a decision it recorded** (M2e: "it says
   * nothing about who is signed in, which is a decision and not a gap"). That decision was
   * about a *row displaying* who is signed in, and its cost argument — a second live read on a
   * screen opened at every launch — is what this weighs against: `useAuthSession` is still the
   * one owner of the answer (§4.1 is about a second *implementation*, not a second caller), and
   * the alternative is drawing *Delete account* to a diver who has none, which is the dead
   * affordance §10 has an entry about. §7.5's pending indicator is the precedent: it "appears
   * only when signed in", for the same shape of reason.
   */
  const authSession = useAuthSession();
  const { session, resolved: sessionResolved } = authSession;
  // Issue #24: a guest's Settings opens with the offer card, and its Account row steps aside.
  // Asked of the one read above, never of a second subscription (§4.1, the review of PR #52):
  // two reads could disagree for a moment and draw both the card and the row, or neither.
  const offerAccount = offersAccount(authSession);
  // #56: the admin's own section, on the web only and only for the admin (`useIsAdmin`).
  const showAdmin = useIsAdmin();
  // Narrowed once here rather than inside each handler, exactly as `AccountScreen` does with
  // the same union: `cloud` is a module constant and the discriminated union is what makes
  // `client` reachable at all (cloud/supabase.ts).
  const destructiveClient = cloud.configured ? cloud.client : null;
  const [destructiveAct, setDestructiveAct] = useState<DestructiveAct | null>(null);
  /**
   * What the last one of them did, as the lines a diver reads — **held outside the signed-in
   * branch on purpose**.
   *
   * A successful deletion ends the session, which unmounts the controls; a notice rendered
   * beside them would vanish in the same frame that produced it. It is the mirror of the bug
   * `AccountScreen` records about §7.4's adoption sentence, where the count had to survive the
   * re-render the arriving session caused.
   */
  const [destructiveNotice, setDestructiveNotice] = useState<string[] | null>(null);
  /**
   * §10's in-flight guard, in the half that enforces anything (`AccountScreen`): the ref is written and read synchronously, so the second
   * call of a double-confirm is turned away before it reaches the network, where
   * `destructiveAct` is a render flag that by definition lags a render behind. It matters more
   * here than anywhere else in the app — the second call of a doubled *Delete account* is a
   * second `delete_account` against an account that no longer exists.
   */
  const destructiveRef = useRef(false);

  /**
   * Runs one of the two acts, and **reports its own outcome in every case**.
   *
   * §1: "never block", and every one of these has an offline case — a start over whose
   * tombstones could not be sent, a deletion that could not reach the server at all. **Refusing
   * is correct and silence is not** (M2e's sign-out refusal is the precedent), so both arms of
   * both outcomes end in a sentence on this screen and neither ends in a dialog: §0.6 puts what
   * went wrong in text, under the pills it belongs to.
   *
   * Neither act is retried, queued or hidden behind a spinner that outlives it. The one thing
   * this function decides is the *sentence*; the sequences themselves are `cloud/auth.ts`'s,
   * which is where their ordering arguments live.
   */
  const runDestructive = (act: DestructiveAct, run: () => Promise<string[]>) => {
    if (destructiveRef.current) return;
    destructiveRef.current = true;
    setDestructiveAct(act);
    // Cleared at the START of the attempt, never on a timer — the rule the location row and
    // the export pills above both follow, so a sentence reads as "still true" for exactly as
    // long as it still is.
    setDestructiveNotice(null);
    void (async () => {
      try {
        setDestructiveNotice(await run());
      } finally {
        // Released on both paths, so a refusal leaves controls a diver can press again rather
        // than ones that silently stopped working.
        destructiveRef.current = false;
        setDestructiveAct(null);
      }
    })();
  };

  const runStartOver = () =>
    runDestructive('startOver', async () => {
      const outcome: StartOverOutcome = await startOver(localLogbook);
      return [outcome.ok ? t('settings.startOverDone') : outcome.message];
    });

  const runDeleteAccount = (client: NonNullable<typeof destructiveClient>) =>
    runDestructive('deleteAccount', async () => {
      const outcome: DeleteAccountOutcome = await deleteAccount(client, localLogbook);
      return outcome.kind === 'deleted'
        ? accountDeletedSentences(outcome.sitesKept, outcome.centresKept)
        : [outcome.message];
    });

  /**
   * The two confirmations, drawn by the platform and not by this app (§10: "a destructive
   * confirmation is OS chrome; the app's own control stays muted"). §0.1 reserves colour for
   * depth, so there is nothing here to make a destructive control look destructive — the weight
   * goes into a dialog this app does not draw, and `platform/confirmDestructive.ts` owns which
   * one, native and browser alike.
   */
  const confirmStartOver = () => {
    confirmDestructive({
      title: startOverTitle(),
      body: startOverBody(),
      confirmLabel: t('settings.startOver'),
      cancelLabel: t('common.cancel'),
      onConfirm: runStartOver,
    });
  };

  const confirmDeleteAccount = (client: NonNullable<typeof destructiveClient>) => {
    confirmDestructive({
      title: deleteAccountTitle(),
      body: deleteAccountBody(),
      confirmLabel: t('settings.deleteAccount'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => runDeleteAccount(client),
    });
  };

  const runExport = (kind: ExportKind) => {
    if (exporting !== null) return;
    setExporting(kind);
    // Cleared at the start of the attempt, exactly as the location row's refusal is, so the
    // sentence stands for as long as it is still true and no longer.
    setExportError(null);
    void (async () => {
      try {
        // Asked once, here, rather than subscribed to — see `cloud/currentUser.ts` for why
        // this screen still says nothing about who is signed in. It decides which community
        // sites and centres are this diver's, and nothing else.
        const source = await readExportSource(db, await currentUserId());
        const file = EXPORT_KINDS[kind].build(source, units);
        const outcome = await shareTextFile(file.name, file.text);
        if (outcome === 'unavailable') setExportError(t('settings.exportUnavailable'));
      } catch {
        setExportError(t('settings.exportFailed'));
      } finally {
        setExporting(null);
      }
    })();
  };

  /**
   * §9's import (M3o — Task 7). Which file is being prepared has no equivalent here — a diver
   * hands over a whole folder at once, not one of two named files — so `importing` is a plain
   * flag and `importMessage` is the one line reporting what came of the last attempt, on
   * `exportError`'s own shape one section above.
   */
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  /**
   * **Picks, reads and writes, and says what happened — never a merge screen, a preview or an
   * undo** (this task's own boundary). §9's UDDF and the rest arrive by adding an importer to
   * the registry, not by this screen learning a new shape.
   *
   * **Guarded the way `runExport` is** (`exporting !== null`, just above): a plain
   * `if (importing) return;`, not a ref. Read what that actually protects against precisely —
   * it turns away a second press once React has re-rendered with `importing: true`, and by
   * that render `disabled={acting}` on the pill below has *already* refused the press before
   * this line is ever reached. It is not a barrier against two presses landing in the same
   * synchronous tick with no render between them: `importing` here is read from the closure
   * `runImport` was created with at the last render, so a truly simultaneous second call would
   * see the same `false` the first one did. `AccountScreen.tsx`'s `busyRef` is what a real
   * barrier against that looks like when a screen actually needs one (its own test explains why
   * a `useState` guard cannot be that barrier). This pill does not: a diver's thumb is not the
   * system file picker, and this guard is `runExport`'s own kind — cheap consistency with every
   * other busy flag here, not a load-bearing lock.
   *
   * **`pickImportFiles` can reject, and this `try` is where that is caught.** Its own docblock
   * argues at length for rejecting — rather than resolving `'unavailable'` — when a chosen
   * file's bytes fail to read: an iCloud download stalling, a permissions problem, a genuine
   * and unexpected failure and not one of its two ordinary outcomes. `importFiles` does not
   * reject on its own account (`db/importDives.ts`'s own docblock: every failure it meets, file
   * by file and dive by dive, becomes an `ImportOutcome` entry instead), so in practice this
   * `catch` exists for the picker's read failure alone — but it is written around both calls
   * for the same reason `runExport`'s is around its own several awaits: the diver does not
   * care which line threw, only that nothing was written and that trying again is the answer,
   * which is exactly what `settings.importUnexpected` says and no more.
   */
  const runImport = async () => {
    if (importing) return;
    setImporting(true);
    setImportMessage(t('settings.importing'));
    try {
      const picked = await pickImportFiles();
      // A cancelled picker is not a failure and says nothing at all — the diver already knows
      // they backed out; the location row's own `Preparing…` rule, applied to being told
      // nothing rather than something.
      if (picked === 'cancelled') return setImportMessage(null);
      if (picked === 'unavailable') return setImportMessage(t('settings.importUnavailable'));

      const outcome = await importFiles(db, picked);
      // The two counts only — `t()` takes a flat `{{key}}` dictionary, and `outcome.failed` is
      // read below instead, grouped by reason rather than interpolated as a list.
      const said = [t('settings.importDone', { imported: outcome.imported, alreadyThere: outcome.alreadyThere })];
      // Grouped by reason and reported in `IMPORT_FAILURE_KEYS`' own order, never joined into
      // one list: folding "picked the wrong file" in with "this file is damaged" would turn a
      // fixable mistake into something as final-looking as one that is not. The order comes
      // from that object itself rather than a second list beside it, the same `Object.keys`
      // idiom the JSX below uses for `EXPORT_KINDS` — a fourth reason added there gets a
      // required entry in `IMPORT_FAILURE_KEYS` (its `Record` type demands one) and is iterated
      // here automatically, rather than silently never being reported.
      for (const reason of Object.keys(IMPORT_FAILURE_KEYS) as ImportFailureReason[]) {
        const files = outcome.failed.filter((file) => file.reason === reason).map((file) => file.name);
        if (files.length > 0) said.push(t(IMPORT_FAILURE_KEYS[reason], { files: files.join(', ') }));
      }
      setImportMessage(said.join(' '));
    } catch {
      // Before this `catch` existed, a rejection here (see above) left `importing` released by
      // the `finally` below — the pill looked pressable again — but `importMessage` was never
      // written over, so the caption sat on `t('settings.importing')` forever and the diver was
      // told nothing at all. `runExport`'s own `catch { setExportError(t('settings.exportFailed')); }`,
      // the handler immediately above this one, is this one's exact shape.
      setImportMessage(t('settings.importUnexpected'));
    } finally {
      // Released on both paths, for the reason every busy flag in this app is: a control that
      // silently stopped working is the failure, not the failure it was reporting.
      setImporting(false);
    }
  };

  // While any act runs every act pill is disabled: each handler already refuses a second press, and
  // the pills say so (#5).
  const acting = exporting !== null || importing || destructiveAct !== null;

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      {/* `keyboardShouldPersistTaps="handled"`, the same as the dive form's own ScrollView.
          RN's default is `'never'`, under which the first tap anywhere while a field has
          focus is spent dismissing the keyboard and never reaches what it landed on — so
          with the count field open, tapping Metric or Imperial would do nothing visible and
          need a second tap. `'handled'` lets a control that handles the tap have it, while
          a tap on the background still dismisses the keyboard and blurs the field, which is
          what runs `settleCount` below. */}
      <ScrollView
        style={styles.settingsScroll}
        // **The last row's clearance is the device's** (M1h — `screenBottomInset`,
        // theme/styles.ts). This ScrollView is its root's only child, so it runs to the
        // bottom of the display and its content scrolls under the tab bar; the 40 pt it
        // inherited while `settingsContent` was shared with the dive form is 43 short of the
        // 83 a screen inside `(tabs)` reports. The form's copy keeps its constant and is
        // right to: its scroll stops at `formFooter`, which spends the inset itself. Nothing
        // stops this one. Not yet visible with two settings and nothing else — the content does
        // not reach the bottom — which is exactly how the same defect stayed hidden on the
        // Dives list until a logbook was long enough to scroll.
        contentContainerStyle={[styles.settingsContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.settingsHeading}>{t('settings.title')}</Text>

        {/* **A guest's Settings opens with the account offer** (issue #24, the owner's call) —
            the first-run screen's card, at the top, where a phone puts its own account. Whether
            it shows is `offersAccount`'s answer, the same one the empty logbook reads. Nothing
            to dismiss: signing in is what takes it away. */}
        {offerAccount && (
          <View style={styles.settingsAccountOffer}>
            <AccountOfferCard scheme={scheme} onPress={() => router.push('/account')} />
          </View>
        )}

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

        {/* §3's **location access**, in the place §3 lists it: after the settings and before
            account & sync.

            **A row, not a new idiom** (§0.6) — the label leading and muted like *Units*' own,
            the value trailing, the hairline on the top edge that `formField` draws, and the
            48 dp floor `formFieldRow` carries (§0.5). It is a setting about the app that
            happens to be set somewhere else, so it takes the setting's muted label rather than
            the full ink *Account & sync* wears: that row is a destination with no value, and
            this one holds one. **No chevron either way** — §0.6 spends that mark on in-place
            disclosure alone, "never on navigation".

            It announces `label: value` rather than "Open Settings", which is the other shape
            this screen's pressable rows use. The difference is what a diver needs from it:
            the account row has nothing to say but where it goes, and this row's whole reason
            to exist is the answer it carries. The caption below says what a press does, in
            the diver's own words rather than in a control's.

            **A section of its own** (M3n), so the location control does not read as part of
            whatever sits above it. The treatment is §0.6's `clusterLabel`, the same one every
            section on every screen uses. */}
        <Text style={styles.settingsSectionTitle}>{t('settings.locationSection')}</Text>
        <View>
          <Pressable
            style={pressedStyle(styles, 'row', styles.formField)}
            onPress={openDeviceSettings}
            accessibilityRole="button"
            accessibilityLabel={t('settings.locationRow', {
              label: locationLabel(),
              status: locationText?.status ?? locationUnread(),
            })}
          >
            <View style={styles.formFieldRow}>
              <Text style={styles.formFieldLabel}>{locationLabel()}</Text>
              {/* Value and ↗ travel together, so the mark stands 10 pt after the value (#5). */}
              <View style={styles.settingsValueEnd}>
                <Text
                  style={
                    locationText === null ? styles.settingsLocationStatusUnread : styles.settingsLocationStatus
                  }
                >
                  {locationText?.status ?? locationUnread()}
                </Text>
                <RowMark kind="out" scheme={scheme} />
              </View>
            </View>
          </Pressable>
          {(locationText !== null || locationError !== null) && (
            <View style={styles.settingsCaption}>
              {locationText !== null && <Text style={styles.settingsCaptionText}>{locationText.note}</Text>}
              {locationError !== null && <Text style={styles.settingsCaptionText}>{locationError}</Text>}
            </View>
          )}
        </View>

        {/* §3's **certification wallet** (M3b), in the place §3 lists it: after location
            access and before account & sync.

            **A list, not a setting**: a cluster-label heading (§0.6), a `formField` row per card,
            and the editor one route deeper.

            **Only one sentence stands where the rows would be.** The empty case needs none: the *+ Add* pill below is on screen whether or not the
            wallet holds anything, so a diver who has never added a card is looking at a
            control that says what to do rather than at a section with no visible way in. The
            read-failure case still needs
            saying, because "couldn't read them" and "you have none" are the distinction
            `useCertifications`' `error` field exists for, and it is `certificationsUnreadable`
            rather than a literal here because the editor says the
            same sentence about the same event one route deeper.

            `certificationsResolved` still gates it, on M1f's rule — a screen with no answer
            must not state one — and that works in this order only because a failed read counts
            as an answer (`isResolved`, db/liveQuery.ts). */}
        <View>
          <Text style={styles.settingsSectionTitle}>{t('settings.certificationsSection')}</Text>
          {certifications.map((certification) => (
            <CertificationRow
              key={certification.id}
              certification={certification}
              today={today}
              scheme={scheme}
              styles={styles}
            />
          ))}
          <PillRow scheme={scheme}>
            <OutlinePill
              label={t('settings.addCertification')}
              announce={t('settings.addCertificationSpoken')}
              onPress={() => router.push('/certification/new')}
              scheme={scheme}
              disabled={acting}
            />
          </PillRow>
          {certificationsResolved && certificationsError !== undefined && (
            <View style={styles.settingsCertificationEmpty}>
              <Text style={styles.settingsCaptionText}>{certificationsUnreadable()}</Text>
            </View>
          )}
        </View>

        {/* The diver's own **gear** (#58), after the wallet and in the same grammar: a cluster-label
            heading, a row per item (the drawing, the name, its type and how many dives), the *+ Add an item* pill,
            and the read-failure sentence standing where the rows would be. The gear is in `compareGear`'s order
            from the hook. **Retired items are behind *Retired · N*, shown only when there are some**: they are
            not offered on the dive form, so they are not the list a diver is looking for here. A count that
            could not be read leaves the type alone on the second line (`GearRow`). */}
        <View>
          <Text style={styles.settingsSectionTitle}>{t('settings.gearSection')}</Text>
          {liveGear.map((item) => (
            <GearRow key={item.id} item={item} use={gearUseOf(item)} scheme={scheme} styles={styles} />
          ))}
          {/* No *Add an item* while the list could not be read: an invite to add gear the diver may already
              own would make a second copy (`DiveFormGear` hides its add tile in the same state). */}
          {!(gearResolved && gearError !== undefined) && (
            <PillRow scheme={scheme}>
              <OutlinePill
                label={t('settings.addGear')}
                announce={t('settings.addGearSpoken')}
                onPress={() => router.push('/gear/new')}
                scheme={scheme}
                disabled={acting}
              />
            </PillRow>
          )}
          {/* The fold discloses rows in place, so it carries §0.6's drawn chevron — `FormGroup`'s mark,
              down while closed and turned up while open — and its label is in muted ink, where *Add an
              item* above it is a full-ink action. */}
          {retiredGear.length > 0 && (
            <Pressable
              style={pressedStyle(styles, 'row', styles.formField)}
              onPress={() => setRetiredGearShown((shown) => !shown)}
              accessibilityRole="button"
              accessibilityState={{ expanded: retiredGearShown }}
              accessibilityLabel={t('settings.gearRetired', { count: retiredGear.length })}
            >
              <View style={styles.formFieldRow}>
                <Text style={styles.settingsGearRetiredLabel}>
                  {t('settings.gearRetired', { count: retiredGear.length })}
                </Text>
                <RowMark kind="fold" open={retiredGearShown} scheme={scheme} />
              </View>
            </Pressable>
          )}
          {retiredGearShown &&
            retiredGear.map((item) => (
              <GearRow key={item.id} item={item} use={gearUseOf(item)} scheme={scheme} styles={styles} />
            ))}
          {gearResolved && gearError !== undefined && (
            <View style={styles.settingsCertificationEmpty}>
              <Text style={styles.settingsCaptionText}>{t('unreadable.gear')}</Text>
            </View>
          )}
        </View>

        {/* §3's **account & sync** — the way into the account screen for anyone who is not a
            guest: signed in, not yet answered, or on a build with no backend (where the screen
            it opens is what explains the missing backend). **A guest has the offer card at the
            top of this screen instead** (issue #24), and one way in at a time: the same
            destination offered twice on one screen would be two answers to one question.

            **One row and no section heading**, unlike the wallet above. A cluster label
            names a *group* of rows (§0.6), and this is one row; a heading over a single row
            would be the label written twice. It is separated from the wallet by this
            scroll's own gap and by the row's own top hairline, which `formField` draws.

            **It still says nothing about who is signed in** — the account screen is where that
            is said; this row only goes there.

            **And a section of its own** (M3n), on `locationSection`'s reasoning one row-type
            above: this row was rendering under the certifications heading, so the way into a
            diver's account read as part of their card wallet. */}
        {!offerAccount && (
          <>
            <Text style={styles.settingsSectionTitle}>{t('settings.accountSection')}</Text>
            <Pressable
              style={pressedStyle(styles, 'row', styles.formField)}
              // Absolute and interpolated for the reason `DivesScreen`'s own `openDive` records: expo-router's
              // typed routes check an absolute path against the routes that actually exist on
              // disk, where a relative one is resolved at runtime and checked against nothing.
              onPress={() => router.push('/account')}
              accessibilityRole="button"
              // Says what pressing it does rather than merely what it is called, the same shape
              // every other pressable row on this screen uses.
              accessibilityLabel={t('settings.openAccount')}
            >
              <View style={styles.formFieldRow}>
                <Text style={styles.settingsAccountLabel}>{t('settings.account')}</Text>
                <View style={styles.rowMarkAfterGap}>
                  <RowMark kind="page" scheme={scheme} />
                </View>
              </View>
            </Pressable>
          </>
        )}

        {/* **The admin's way in** (#56), right after *Account*: a section of its own with one row,
            on the same reasoning as that one — a row that opens a page, with the page mark. Drawn
            for the admin alone, on the web alone; everyone else sees no trace of it. */}
        {showAdmin && (
          <>
            <Text style={styles.settingsSectionTitle}>{t('settings.adminSection')}</Text>
            <Pressable
              style={pressedStyle(styles, 'row', styles.formField)}
              onPress={() => router.push('/admin')}
              accessibilityRole="button"
              accessibilityLabel={t('settings.openAdmin')}
            >
              <View style={styles.formFieldRow}>
                <Text style={styles.settingsAccountLabel}>{t('settings.openAdmin')}</Text>
                <View style={styles.rowMarkAfterGap}>
                  <RowMark kind="page" scheme={scheme} />
                </View>
              </View>
            </Pressable>
          </>
        )}

        {/* §3's **data export**, in the place §3 lists it: after account & sync, and before
            the two destructive acts below (M3j).

            **It lands before account deletion deliberately** — an app must never be able to
            destroy a diver's data before it can hand them a copy.

            **A section of two pills and one caption** (#5: an act is a pill, §0.6). Two because
            §8 names two files with two different jobs and `expo-sharing` hands over one file
            per sheet; a single *Export* would have to open two sheets in a row, which reads as
            the first one having failed. One caption for the pair rather than one under each,
            because two captions between two adjacent pills read as two sections.

            The pills announce what pressing them does, as every other control on this screen
            does. */}
        <View>
          <Text style={styles.settingsSectionTitle}>{t('settings.exportSection')}</Text>
          <PillRow scheme={scheme}>
            {(Object.keys(EXPORT_KINDS) as ExportKind[]).map((kind) => (
              <Fragment key={kind}>
                {/* Disabled while any act runs: `runExport` refuses a second press, and this is
                    that refusal said to the screen reader as well as to the thumb. */}
                <OutlinePill
                  label={t(EXPORT_KINDS[kind].label)}
                  onPress={() => runExport(kind)}
                  scheme={scheme}
                  disabled={acting}
                />
                {/* Only the pill that was pressed says so. A busy word on both would claim the
                    app is doing two things, and the one it is doing is the one that was asked for. */}
                {exporting === kind && (
                  <Text style={styles.settingsExportBusy}>{t('settings.exportBusy')}</Text>
                )}
              </Fragment>
            ))}
          </PillRow>
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>{t('settings.exportContents')}</Text>
            <Text style={styles.settingsCaptionText}>{t('settings.exportFiles')}</Text>
            {exportError !== null && (
              <Text style={styles.settingsCaptionText}>{exportError}</Text>
            )}
          </View>
        </View>

        {/* §9's import (M3o — Task 7), below data export: the diver takes a copy out before
            this app ever brings one in, and the section name leaves room for UDDF and the rest
            without renaming anything.

            **The caption's format list is generated, not typed out** — `importerLabels()` reads
            `domain/import/registry.ts`, so a format added there without a label cannot leave
            this sentence quietly out of date, `EXPORT_KINDS`' own reasoning one section up.

            **One pill, not two** — unlike export's CSV/JSON pair, a diver hands over a folder of
            files in one picker press, and `db/importDives.ts` works out what each one is. A pill
            and not a row, because it *does* something rather than holding a value (#5, §0.6).

            **`importMessage` already carries all three failure sentences when it needs to**
            (`runImport`, above) — this section draws whatever it is handed rather than choosing
            among them, so the JSX here does not repeat the reasoning for why there are three. */}
        <View>
          <Text style={styles.settingsSectionTitle}>{t('settings.importSection')}</Text>
          <PillRow scheme={scheme}>
            <OutlinePill
              label={t('settings.importLabel')}
              onPress={runImport}
              scheme={scheme}
              disabled={acting}
            />
          </PillRow>
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>
              {t('settings.importFormats', { formats: importerLabels().join(', ') })}
            </Text>
            {importMessage !== null && (
              <Text style={styles.settingsCaptionText}>{importMessage}</Text>
            )}
          </View>
        </View>

        {/* Help (#57, §6.7): after Data import and before Delete, so a guest — who has no Delete —
            finds it last. One row, *Contact us*, with the support address as its value in mono;
            pressing it hands `mailtoUrl(SUPPORT_EMAIL)` to the mail app. The address is the one
            constant in `domain/support.ts`, and `mailtoUrl` is the same allowlist the centre page
            passes a centre's email through — a refusal (`null`) leaves a row with nothing to
            press rather than a link built from unchecked text. The caption says what it is for. */}
        <View>
          <Text style={styles.settingsSectionTitle}>{t('settings.helpSection')}</Text>
          <Pressable
            style={pressedStyle(styles, 'row', styles.formField)}
            onPress={supportHref === null ? undefined : () => void openContactUrl(supportHref)}
            accessibilityRole="button"
            accessibilityLabel={`${t('settings.contactUs')}, ${SUPPORT_EMAIL}`}
          >
            <View style={styles.formFieldRow}>
              <Text style={styles.settingsHelpLabel}>{t('settings.contactUs')}</Text>
              {/* The mail app is outside Ponor, so the row ends in ↗ (#5), travelling with the
                  address as *Location access*'s does with its status — and only when it opens. */}
              <View style={styles.settingsValueEnd}>
                <Text style={styles.settingsHelpAddress}>{SUPPORT_EMAIL}</Text>
                {supportHref !== null && <RowMark kind="out" scheme={scheme} />}
              </View>
            </View>
          </Pressable>
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>{t('settings.helpNote')}</Text>
          </View>
        </View>

        {/* §7.4's other two destructive acts (M3j), in the place §3 lists the second of them:
            "account & sync, data export (CSV + JSON), **delete account**", in that order. The
            adjacency is the point rather than the layout — §8 pairs Art. 20 with Art. 17 in one
            sentence, and this is the app never being able to destroy a diver's logbook on a
            screen that cannot also hand them a copy. The two export pills are the section
            directly above, which is what makes *"export your logbook first"* a thing a diver
            can act on rather than a reference to somewhere else.

            **This is the end of the content, where §0.6 puts a deliberate act** — "where it
            takes a reach". Nothing follows it.

            ── A guest gets nothing here, and that is the answer rather than a gap ───────────

            Neither act exists without an account: there is no account to start over on, and
            none to delete. What a guest *could* have been offered is a bulk erase of the local
            logbook, and it is refused on three grounds. §7.4 has already ruled out the third
            act for a diver who has one — "a local-only clear that keeps the account is a no-op
            with extra steps" — and for a guest the same control is the opposite extreme: the
            logbook exists **nowhere else**, so it would be the one act in this app with no undo
            of any kind. §7.4's whole gate is built to never destroy rows the server has not
            got, and for a guest *every* row is such a row, so the rule applied honestly refuses
            always — a control that can only ever refuse is the dead affordance §10 has an entry
            about. And the diver is not without a way: dives delete one at a time already, and
            since M3i they can take a copy first from the pills above.

            **The pills wait for the session read** (`sessionResolved`), which is M1f's rule as
            `AccountScreen` and `DiveDetailScreen` both apply it: a screen must not answer "you
            are not signed in" before anything has looked. Here the cost of getting it wrong is
            a section that appears a frame late rather than one that lies, and it is still the
            same rule.

            **The notice outlives the pills deliberately** — a successful deletion ends the
            session, so the block that reported it would otherwise unmount in the same frame. */}
        {(destructiveNotice !== null ||
          (sessionResolved && session !== null && destructiveClient !== null)) && (
          <View>
            <Text style={styles.settingsSectionTitle}>{t('settings.destructiveSection')}</Text>
            {sessionResolved && session !== null && destructiveClient !== null && (
              <>
                <PillRow scheme={scheme}>
                  <OutlinePill
                    label={t('settings.startOver')}
                    onPress={confirmStartOver}
                    scheme={scheme}
                    destroys
                    disabled={acting}
                  />
                  {/* Only the act that is running says so — the export pills' own rule: a busy
                      word on both would claim the app is doing two things. */}
                  {destructiveAct === 'startOver' && (
                    <Text style={styles.settingsDestructiveBusy}>{t('settings.destructiveBusy')}</Text>
                  )}
                  <OutlinePill
                    label={t('settings.deleteAccount')}
                    onPress={() => confirmDeleteAccount(destructiveClient)}
                    scheme={scheme}
                    destroys
                    disabled={acting}
                  />
                  {destructiveAct === 'deleteAccount' && (
                    <Text style={styles.settingsDestructiveBusy}>{t('settings.destructiveBusy')}</Text>
                  )}
                </PillRow>
              </>
            )}
            <View style={styles.settingsCaption}>
              {sessionResolved && session !== null && destructiveClient !== null && (
                <Text style={styles.settingsCaptionText}>{t('settings.destructiveNote')}</Text>
              )}
              {destructiveNotice?.map((line) => (
                <Text key={line} style={styles.settingsCaptionText}>
                  {line}
                </Text>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
