import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DepthProfile } from '../components/DepthProfile';
import { symbolName, type PlatformSymbol } from '../components/symbolName';
import { attachProfile } from '../db/attachProfile';
import { db } from '../db/client';
import { type DivePatch } from '../db/dives';
import { useDives } from '../db/useDives';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { measuredChanges, mergedPatch, type MeasuredField, type MergeChoices } from '../domain/import/profileMerge';
import { type ImportedDive } from '../domain/import/types';
import { type Dive } from '../domain/types';
import { formatDepth, formatDiveDate, formatDuration, formatTemperature } from '../format/display';
import { type UnitSystem } from '../format/units';
import { t, useT, type TranslationKey } from '../i18n';
import { leaveTo } from '../navigation/leaveScreen';
import { forgetProfile, pendingProfile, type PendingProfile } from '../navigation/profilePick';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { liftedBottomInset, makeStyles, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import {
  ChangeRow,
  GasGroup,
  gasView,
  PairingSheet,
  SettingsGroup,
  useMergeChoices,
  type GasView,
} from './AddProfileGas';
import { notifyAttachRefusalIn } from './attachRefusal';

/**
 * The other-day notice's glyph (#25, strip 5): an ink info circle. Exported for
 * `symbolName.test.tsx`'s census, as the record sheet's glyphs are.
 */
export const PROFILE_NOTICE_GLYPH: PlatformSymbol = { ios: 'info.circle', android: 'info' };

/** What each measured field is called on the page — the form's and the detail's own words. */
const FIELD_LABEL: Record<MeasuredField, TranslationKey> = {
  date: 'field.date',
  timeIn: 'field.timeIn',
  maxDepthM: 'field.maxDepth',
  durationMin: 'field.duration',
  avgDepthM: 'field.avgDepth',
  waterTempC: 'field.waterTemp',
};

/**
 * One measured value as the dive detail reads it, in the diver's units: the date and the figures
 * through the detail's own formatters, a time as written. A figure a formatter will not draw (one
 * that is not a real depth, say) reads as its plain number rather than as nothing, so a row never
 * stands empty.
 */
function shown(field: MeasuredField, value: string | number, units: UnitSystem): string {
  if (typeof value === 'string') return field === 'date' ? formatDiveDate(value) : value;
  switch (field) {
    case 'maxDepthM':
    case 'avgDepthM':
      return formatDepth(value, units) ?? String(value);
    case 'durationMin':
      return formatDuration(value) ?? String(value);
    case 'waterTempC':
      return formatTemperature(value, units) ?? String(value);
    default:
      return String(value);
  }
}

/** One row of *Will change* or *Will be filled in*, already in words. */
interface ListedRow {
  field: MeasuredField;
  kind: 'change' | 'fill';
  value: string;
  /** What the diver had; null for a fill. */
  yours: string | null;
}

/**
 * **What the page lists** (spec §2, §3): `measuredChanges` in the diver's units, less every change
 * whose two values read the same at the precision the detail draws — a typed 24.3 m against the
 * computer's 24.33 m is no change anyone could see. Only the listing drops it: the patch still
 * writes the computer's precise figure.
 */
function listedRows(dive: Dive, file: ImportedDive['dive'], units: UnitSystem): ListedRow[] {
  return measuredChanges(dive, file).flatMap((change): ListedRow[] => {
    const value = shown(change.field, change.computer, units);
    if (change.yours === null) return [{ field: change.field, kind: 'fill', value, yours: null }];
    const yours = shown(change.field, change.yours, units);
    return yours === value ? [] : [{ field: change.field, kind: 'change', value, yours }];
  });
}

/**
 * **The dive's number once the file is on it**, or null when it holds (spec §2.3). A changed date
 * moves a dive, and so does a filled or changed time: within a day a timed dive sorts before an
 * untimed one, ahead of hand order (`compareDiveOrder`).
 *
 * Numbered with the offset `useDives` numbered the logbook with — the diver's dives before Ponor —
 * read back out of its own answer rather than read a second time: `numbers` is that offset plus
 * each dive's rank, so the two can never disagree, even while the settings read has not landed.
 */
function numberOnceAttached(logbook: Dive[], numbers: ReadonlyMap<string, number>, attached: Dive): number | null {
  const now = numbers.get(attached.id);
  const rank = assignDiveNumbers(logbook, 0).get(attached.id);
  if (now === undefined || rank === undefined) return null;
  const patched = logbook.map((d) => (d.id === attached.id ? attached : d));
  const next = assignDiveNumbers(patched, now - rank).get(attached.id);
  return next === undefined || next === now ? null : next;
}

/** Everything the page shows that is read from the live dive and logbook. */
interface PageView {
  sub: string;
  /** The dive already carries this file: the page shows the profile, says so, and writes the
   * samples only. */
  same: boolean;
  /** The dive as it will be, which the profile card scales its axis and gas trace from. */
  preview: Dive;
  /** What *Add profile* writes; null for a file already on the dive, which writes its samples only. */
  patch: DivePatch | null;
  changes: ListedRow[];
  fills: ListedRow[];
  /** The dive's new number, and the group whose row moved it. */
  becomes: { number: number; in: ListedRow['kind'] } | null;
  otherDay: string | null;
  /** *Gas & cylinders* and *From the computer's settings*; null for a file that names no gas. */
  gas: GasView | null;
}

function pageView(
  dive: Dive,
  logbook: Dive[],
  numbers: ReadonlyMap<string, number>,
  entry: PendingProfile,
  choices: MergeChoices,
  units: UnitSystem,
): PageView {
  const { imported, source } = entry;
  // A blank device name reads as absent, as on the detail's *Imported from* row.
  const device = imported.dive.importDevice?.trim() || entry.label;
  const sub = t('addProfile.sub', { number: numbers.get(dive.id) ?? '—', date: formatDiveDate(dive.date), device });
  // Spec §5: the dive already carries this file, so the merge happened before. Running it again
  // would offer back what the diver refused, preselected. Read from the live dive as well as from
  // the detail's check (review ruling R10): a save whose samples write failed has already written
  // the dive, the file's identity with it, and so has another device that attached this file
  // meanwhile. The writer then only completes the profile, so nothing else may be offered.
  const same = entry.same || (dive.importSource === source && dive.importId === imported.importId);
  if (same) {
    return { sub, same, preview: dive, patch: null, changes: [], fills: [], becomes: null, otherDay: null, gas: null };
  }

  const patch = mergedPatch(dive, imported, source, choices);
  const preview = { ...dive, ...patch } as Dive;
  const rows = listedRows(dive, imported.dive, units);
  const next = numberOnceAttached(logbook, numbers, preview);
  // Only a date or a time moves a dive, and neither is ever dropped as equal at display.
  const mover = rows.find((row) => row.field === 'date' || row.field === 'timeIn');
  const otherDay =
    imported.dive.date === dive.date
      ? null
      : t('addProfile.otherDay', { file: formatDiveDate(imported.dive.date), dive: formatDiveDate(dive.date) });
  return {
    sub,
    same,
    preview,
    patch,
    changes: rows.filter((row) => row.kind === 'change'),
    fills: rows.filter((row) => row.kind === 'fill'),
    becomes: next === null || mover === undefined ? null : { number: next, in: mover.kind },
    otherDay,
    gas: gasView(dive.tanks, imported.dive.tanks ?? [], choices, units),
  };
}

/** Leaving the page, to the dive it sits on — the detail below it, or that dive on a cold link —
 * and marking it left (`left`), so nothing that answers afterwards leaves it a second time. */
function leaveFor(left: { current: boolean }, diveId: string | undefined): void {
  left.current = true;
  leaveTo(diveId === undefined ? '/' : `/dive/${diveId}`);
}

export interface AddProfileScreenProps {
  /** The dive the file goes on — the route's `id`. */
  diveId?: string;
  /** The read file's entry in `navigation/profilePick.ts`. */
  token?: string;
}

/**
 * **The *Add profile* page** (#25, spec §2 and §5) at `/dive/[id]/profile`: what one dive
 * computer's file would change on a dive logged by hand, shown before anything is written, and
 * the one press that writes it.
 *
 * From the top: *‹ Cancel*, *Add profile*, the muted line naming the dive and the computer; the
 * file's profile (§0.4: no card without a real series); the notice when the file is from another
 * day; *Will change* — each measured value that differs, with the diver's own under it, date first;
 * *Will be filled in*; the line naming the dive's new number when the file moves it, closing the
 * group that moved it; *Gas & cylinders* — which cylinder each gas in the file is, and the
 * pressures it measured there; *From the computer's settings* — two pills per setting; the line
 * saying everything else stays; *Add profile* in the inverted bar. A group with nothing in it is
 * not drawn. A file already on the dive (`same`) shows the profile, a line saying so, and the
 * button, which writes its samples only — whether the detail's check found it there or the live
 * dive has carried it since (a save whose samples write failed, or another device's attach).
 *
 * **The patch is built from `choices`** (the merge's pairing and refused settings), which start at
 * the merge's own proposal and change only through the gas groups and the pairing sheet
 * (`AddProfileGas.tsx`, which owns them) — so what is listed and what is written are one patch.
 *
 * **Saving**: a ref turns a second press away before the first has rendered anything (the form's
 * reason, DESIGN.md §10). What the page showed is held from the press, so the write landing under
 * it while it leaves does not empty its lists. Written → back to the dive. A refusal is said by
 * `notifyAttachRefusalIn`, the one owner of those sentences; a deleted dive also closes the page,
 * the others leave it standing. A failed write says *Couldn't save* and stays to be tried again.
 * A dive deleted under the open page (another device's delete, pulled in) is said in the same
 * words and closes the page the same way, once — not while a save is out, which finds it itself.
 *
 * **The first way off the page wins** (`PlacePickerScreen`'s rule). Once a save has started,
 * *‹ Cancel* stands down — the press is already on its way out, and a Cancel landing before the
 * write answered would pop the page, then the save's own leaving would pop the dive under it too.
 * A swipe back cannot be stood down, so a save whose page has gone by the time the write answers
 * does nothing more: no second navigation and no alert over a screen the diver has moved on from.
 *
 * An unknown token — a JS reload under the page lost the registry, or a link nobody registered —
 * closes the page without writing. The entry is forgotten when the page closes, however it does.
 */
export default function AddProfileScreen({ diveId, token }: AddProfileScreenProps) {
  useT();
  const scheme: ColorScheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const { dives, numbers, resolved, error } = useDives();
  const units = useUnitSystem();
  // Read once, as the place picker reads its request: the entry is the file the diver picked for
  // THIS dive, and one registered for another is no answer here.
  const [entry] = useState(() => {
    const found = token === undefined ? null : pendingProfile(token);
    return found !== null && found.diveId === diveId ? found : null;
  });
  // Non-null from a press until the write fails or is refused: what the diver confirmed.
  const [confirmed, setConfirmed] = useState<PageView | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // A save in flight, written and read synchronously so a second press — of either button — is
  // turned away before the first has rendered anything.
  const savingRef = useRef(false);
  // Whether the page is still up when the write answers.
  const aliveRef = useRef(true);
  // Whether the page has already been left, by whichever way out (`leaveFor`): it is left once.
  const leftRef = useRef(false);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (entry === null) leaveFor(leftRef, diveId);
  }, [entry, diveId]);
  useEffect(
    () => () => {
      if (token !== undefined) forgetProfile(token);
    },
    [token],
  );

  const saving = confirmed !== null;
  const dive = entry === null ? undefined : dives.find((d) => d.id === entry.diveId);
  // **The dive deleted under the open page** (review ruling R11) — on another device, through a
  // sync pull. The page has nothing left to show, so it says why, in the refusal's own words, and
  // leaves as a save that found the dive gone does. Only once the dives read has answered with
  // dives (an empty list before it, or after a failed read, is no answer about this one); never
  // while a save is out, which finds it gone itself and says so; and never once the page is left.
  const goneUnder = entry !== null && resolved && error === undefined && dive === undefined;
  useEffect(() => {
    if (!goneUnder || saving || leftRef.current) return;
    notifyAttachRefusalIn({ kind: 'gone' }, { dives, numbers });
    leaveFor(leftRef, entry?.diveId);
  }, [goneUnder, saving, entry, dives, numbers]);

  const cancel = () => {
    if (!savingRef.current) leaveFor(leftRef, diveId);
  };

  const save = async (view: PageView) => {
    if (entry === null || savingRef.current) return;
    savingRef.current = true;
    setConfirmed(view);
    setSaveError(null);
    const release = () => {
      savingRef.current = false;
      setConfirmed(null);
    };
    let result: Awaited<ReturnType<typeof attachProfile>>;
    try {
      result = await attachProfile(db, entry.diveId, {
        source: entry.source,
        importId: entry.imported.importId,
        patch: view.patch,
        series: entry.imported.series,
      });
    } catch {
      if (!aliveRef.current) return;
      release();
      setSaveError(t('addProfile.saveFailed'));
      return;
    }
    if (!aliveRef.current) return;
    if (result.written) {
      leaveFor(leftRef, entry.diveId);
      return;
    }
    // *Show dive #n* leaves this page as it opens the holder (`replace`), so nothing of the page
    // stays underneath to pop the holder's page later or alert from behind it.
    notifyAttachRefusalIn(result.refusal, { dives, numbers }, (heldId) => {
      leftRef.current = true;
      router.replace(`/dive/${heldId}`);
    });
    if (result.refusal.kind === 'gone') {
      leaveFor(leftRef, entry.diveId);
      return;
    }
    release();
  };

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      {/* Writes nothing; drawn on every frame, the dive's arrival included (§0.6). */}
      <Pressable
        style={pressedStyle(styles, 'dim', styles.formBack)}
        onPress={cancel}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel={t('back.cancelLabel')}
        accessibilityState={{ disabled: saving }}
      >
        <Text style={styles.formBackLabel}>{t('back.cancel')}</Text>
      </Pressable>
      {entry !== null && dive !== undefined && (
        <AddProfileBody
          entry={entry}
          dive={dive}
          logbook={dives}
          numbers={numbers}
          units={units}
          scheme={scheme}
          styles={styles}
          bottomInset={insets.bottom}
          confirmed={confirmed}
          saveError={saveError}
          onSave={(view) => void save(view)}
        />
      )}
    </View>
  );
}

interface AddProfileBodyProps {
  entry: PendingProfile;
  dive: Dive;
  logbook: Dive[];
  numbers: ReadonlyMap<string, number>;
  units: UnitSystem;
  scheme: ColorScheme;
  styles: Styles;
  bottomInset: number;
  /** What the diver confirmed, from a press until the write fails or is refused; null otherwise. */
  confirmed: PageView | null;
  saveError: string | null;
  onSave: (view: PageView) => void;
}

/** The page once the file and its dive are both in hand — mounted then, so `choices` starts from
 * the dive's own cylinders rather than from a render that had not read them yet. The save itself
 * is the page's (`AddProfileScreen`), which owns the way off it. */
function AddProfileBody({
  entry,
  dive,
  logbook,
  numbers,
  units,
  scheme,
  styles,
  bottomInset,
  confirmed,
  saveError,
  onSave,
}: AddProfileBodyProps) {
  const { imported } = entry;
  const gases = imported.dive.tanks ?? [];
  const { choices, move, choose } = useMergeChoices(dive.tanks, gases);
  // The gas whose pairing sheet is up.
  const [sheetGas, setSheetGas] = useState<number | null>(null);

  const view = confirmed ?? pageView(dive, logbook, numbers, entry, choices, units);
  const saving = confirmed !== null;
  // The new-number line closes the group whose row moved the dive.
  const becomesIn = (kind: ListedRow['kind']) => (view.becomes?.in === kind ? view.becomes.number : null);
  return (
    <>
      <ScrollView style={styles.formScroll} contentContainerStyle={styles.formScrollContent}>
        {/* One block, as the *Fill in* page is: its spacing is the board's, not the scroll's gap. */}
        <View>
          <View style={styles.formHeadingRow}>
            <Text style={styles.formHeading}>{t('addProfile.title')}</Text>
          </View>
          <Text style={styles.fillDiveLine}>{view.sub}</Text>
          <DepthProfile dive={view.preview} samples={imported.series} scheme={scheme} units={units} />
          {view.otherDay !== null && (
            <View style={styles.profileNotice}>
              <SymbolView name={symbolName(PROFILE_NOTICE_GLYPH)} size={20} tintColor={styles.profileNoticeInk.color} />
              <Text style={styles.profileNoticeText}>{view.otherDay}</Text>
            </View>
          )}
          <MeasuredGroup title={t('addProfile.changes')} rows={view.changes} becomes={becomesIn('change')} styles={styles} />
          <MeasuredGroup title={t('addProfile.fills')} rows={view.fills} becomes={becomesIn('fill')} styles={styles} />
          {view.gas !== null && (
            <GasGroup rows={view.gas.pairings} styles={styles} disabled={saving} onOpen={setSheetGas} />
          )}
          {view.gas !== null && view.gas.settings.length > 0 && (
            <SettingsGroup rows={view.gas.settings} styles={styles} disabled={saving} onChoose={choose} />
          )}
          <Text style={styles.addProfileAside}>{t(view.same ? 'addProfile.already' : 'addProfile.stays')}</Text>
        </View>
      </ScrollView>
      {sheetGas !== null && !saving && (
        <PairingSheet
          gas={sheetGas}
          tanks={dive.tanks}
          gases={gases}
          pairing={choices.pairing}
          styles={styles}
          onPick={(to) => {
            move(sheetGas, to);
            setSheetGas(null);
          }}
          onClose={() => setSheetGas(null)}
        />
      )}
      {/* The form's failed-save banner, between the scroll and the bar, visible without scrolling. */}
      {saveError !== null && (
        <View style={styles.pageColumn}>
          <View style={styles.formSaveError}>
            <Text style={styles.formSaveErrorText}>{saveError}</Text>
          </View>
        </View>
      )}
      {/* §0.5: the primary action in the bottom third, in the form's fixed bar. No keyboard here. */}
      <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(bottomInset, 24, false) }]}>
        <Pressable
          style={pressedStyle(styles, 'dim', styles.action)}
          onPress={() => onSave(view)}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel={t('addProfile.save')}
          accessibilityState={{ disabled: saving }}
        >
          <Text style={styles.actionLabel}>{t('addProfile.save')}</Text>
        </Pressable>
      </View>
    </>
  );
}

/** *Will change* or *Will be filled in*, with the new-number line closing it when it is this
 * group's row that moves the dive. Nothing at all when the group is empty. */
function MeasuredGroup({
  title,
  rows,
  becomes,
  styles,
}: {
  title: string;
  rows: ListedRow[];
  becomes: number | null;
  styles: Styles;
}) {
  if (rows.length === 0) return null;
  return (
    <>
      <View style={styles.fillClusterHeader}>
        <Text style={styles.fillClusterTitle}>{title}</Text>
      </View>
      {rows.map((row) => (
        <ChangeRow key={row.field} label={t(FIELD_LABEL[row.field])} value={row.value} yours={row.yours} styles={styles} />
      ))}
      {becomes !== null && <Text style={styles.addProfileLine}>{t('addProfile.becomes', { number: becomes })}</Text>}
    </>
  );
}
