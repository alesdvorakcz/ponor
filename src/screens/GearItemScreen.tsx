import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConditionIcon, gearIcon } from '../components/ConditionIcon';
import { FieldNote } from '../components/FieldNote';
import { FormField } from '../components/FormField';
import { OptionChips } from '../components/OptionChips';
import { OutlinePill, PillRow } from '../components/OutlinePill';
import { db } from '../db/client';
import { createGearItem, softDeleteGearItem, updateGearItem, type GearItemPatch } from '../db/gearItems';
import { useGearItems, useGearUse } from '../db/useGearItems';
import { localDateToCalendarDate } from '../domain/datetime';
import { unknownOptionNote } from '../domain/diveFormSchema';
import { gearRefusal, gearTypeOf } from '../domain/gear';
import { GEAR_TYPE_VALUES, type GearItem } from '../domain/types';
import { formatDiveDate } from '../format/display';
import { t, useT } from '../i18n';
import { completeGearPick, forgetGearPick, gearPickRequest } from '../navigation/gearPick';
import { backToSettings } from '../navigation/leaveScreen';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { confirmDestructive } from '../platform/confirmDestructive';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { makeStyles, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** One tile's drawing in the ink and on the ground the tile wears (`OptionChips`' `icon` prop). */
function gearTileIcon(option: string | number, ink: ColorValue, ground: ColorValue): ReactNode {
  return <ConditionIcon name={gearIcon(String(option))} ink={ink} ground={ground} />;
}

/**
 * The two fields as text, plus the item they came from — `CertificationScreen`'s `Draft`, keyed on the id
 * rather than the object for the reason it records: the hook hands back fresh objects on every
 * query, including this screen's own save, and a string settles on the second render.
 */
interface GearDraft {
  sourceId: string | null;
  name: string;
  type: string | null;
}

function draftFor(item: GearItem | null): GearDraft {
  return { sourceId: item?.id ?? null, name: item?.name ?? '', type: item?.type ?? null };
}

/** The calendar day (the device's own) a retirement stamp falls on, said as the dive rows say dates. */
function retiredDate(retiredAt: string): string {
  const day = localDateToCalendarDate(new Date(retiredAt));
  return day === null ? retiredAt : formatDiveDate(day);
}

export interface GearItemScreenProps {
  /** `'create'` writes a new item, `'edit'` the one `gearId` names — `CertificationScreen`'s mode, for its reason:
   * *no item yet* and *the item you asked for is gone* must be told apart, or a missing id would quietly create. */
  mode: 'create' | 'edit';
  gearId?: string;
  /** Set when the dive form opened the page (`openNewGearItem`): completed with the new id instead of
   * going back to Settings. */
  token?: string;
}

/**
 * The item page (#58), at `/gear/new` and `/gear/[id]` via thin wrappers in `src/app/gear/`;
 * `CertificationScreen`'s shape for the same reasons (the list the Settings row was tapped from is
 * the only read, no second query; a draft rather than react-hook-form for two fields).
 *
 * **What it offers follows the counts** (`useGearUse`): *Retire* for an item dives hold, *Delete* only
 * for one **no dive holds**. Delete is offered only when the count has *answered*
 * (`resolved && error === undefined`): a failed read resolves with an empty map, which reads as
 * "nobody holds it", and "could not count" is not "never used".
 *
 * **Retire and Put back write `retiredAt` and nothing else the diver did not change.** A plain
 * Save sends only the name and the type, and only when they differ from the row: `updateGearItem`
 * compares `retiredAt` as a plain string, and the server returns timestamps as `+00:00` where the
 * phone writes `Z`, so re-sending an unchanged `retiredAt` would count as a change and bump the
 * clock over nothing.
 */
export default function GearItemScreen({ mode, gearId, token }: GearItemScreenProps) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const { items, error, resolved } = useGearItems();
  const { use, resolved: useResolved, error: useError } = useGearUse();

  const item =
    mode === 'create' || gearId === undefined ? null : (items.find((candidate) => candidate.id === gearId) ?? null);

  const [draft, setDraft] = useState<GearDraft>(() => draftFor(item));
  // What the page opened with, and what there is to lose is measured against: a sync can bring a newer
  // row under it, and that is nothing the diver wrote.
  const [openedWith, setOpenedWith] = useState<GearDraft>(draft);
  if (draft.sourceId !== (item?.id ?? null)) {
    setDraft(draftFor(item));
    setOpenedWith(draftFor(item));
  }

  const [refused, setRefused] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // §10's in-flight guard: the ref turns the second tap of a double-tap away before it reaches the
  // repository, `busy` is only how that is shown.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const leaveFreely = useDiscardGuard({
    dirty: draft.name !== openedWith.name || draft.type !== openedWith.type,
    subject: 'gear',
    editing: mode === 'edit',
  });
  // **The first way off the page wins**, as on the picker (`PlacePickerScreen`). The page is still drawn
  // while it slides away: a press on *Add item* then would write a second item, and a second way out
  // would take the page underneath. Once it has gone, a write that lands late takes nothing either.
  const leaving = useRef(false);
  /** The way out once something is written: at that moment the page still holds all of it. */
  const done = (go: () => void = backToSettings) => {
    if (leaving.current) return;
    leaving.current = true;
    leaveFreely();
    go();
  };
  // Not claimed here: with something typed the diver is asked, and may stay.
  const cancel = () => {
    if (!leaving.current) backToSettings();
  };

  // Read once, when the page opens. With no request behind the token (`placePick.ts`) there is no dive
  // form waiting, and this is an ordinary new item.
  const [awaited] = useState(() => token !== undefined && gearPickRequest(token) !== null);

  // Forgotten once the page has gone, however it went, and not on *‹ Cancel*: that asks now, and a
  // page that was kept still owes the dive form its item.
  useEffect(() => {
    leaving.current = false;
    return () => {
      leaving.current = true;
      if (token !== undefined) forgetGearPick(token);
    };
  }, [token]);

  if (mode === 'edit' && item === null) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} onPress={backToSettings} />
        <View style={styles.centerFill}>
          {/* Said only once the list has answered, and which sentence depends on `error`: a gear list
              that could not be read says so rather than claiming the item was deleted. */}
          {resolved && (
            <Text style={styles.messageText}>
              {error === undefined ? t('gear.notFound') : t('unreadable.gear')}
            </Text>
          )}
        </View>
      </View>
    );
  }

  const counted = useResolved && useError === undefined;
  const dives = (item !== null && use.get(item.id)?.dives) || 0;
  const retired = item?.retiredAt != null;
  // Ruling R5: Delete needs a count that answered AND said nobody holds the item.
  const deletable = item !== null && counted && dives === 0;
  const retirable = item !== null && !retired && !(counted && dives === 0);

  /**
   * What the diver changed, as a patch; undefined when the draft says the item would hold nothing.
   * **Only an edit to the name or the type can be refused**: an item that arrived by sync with
   * neither (`gearLabel` has a word for it) can still be retired and put back in use.
   */
  const changes = (): GearItemPatch | undefined => {
    const name = draft.name.trim() === '' ? null : draft.name.trim();
    const patch: GearItemPatch = {};
    if (item === null || draft.name.trim() !== (item.name?.trim() ?? '')) patch.name = name;
    if (item === null || draft.type !== item.type) patch.type = draft.type;
    const edited = 'name' in patch || 'type' in patch;
    if (edited && gearRefusal({ name, type: draft.type })) {
      setRefused(true);
      return undefined;
    }
    setRefused(false);
    return patch;
  };

  /** Runs a write under the in-flight guard; a failure is said, a success leaves. */
  const run = async (write: () => Promise<void>, failed: () => void) => {
    if (busyRef.current || leaving.current) return;
    busyRef.current = true;
    setBusy(true);
    setSaveError(null);
    setDeleteError(null);
    try {
      await write();
    } catch {
      failed();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const save = (extra: GearItemPatch = {}) => {
    const patch = changes();
    if (patch === undefined) return Promise.resolve();
    return run(
      async () => {
        if (item === null) {
          // A new item takes the name and the type as typed; `changes()` set both.
          const created = await createGearItem(db, { name: patch.name ?? null, type: patch.type ?? null });
          if (token !== undefined && awaited) done(() => completeGearPick(token, created.id));
          else done();
        } else {
          await updateGearItem(db, item.id, { ...patch, ...extra });
          done();
        }
      },
      () => setSaveError(t('gear.saveFailed')),
    );
  };

  const confirmDelete = () => {
    confirmDestructive({
      title: t('gear.deleteTitle'),
      body: t('gear.deleteBody'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => {
        if (item === null) return;
        void run(
          async () => {
            await softDeleteGearItem(db, item.id);
            done();
          },
          () => setDeleteError(t('gear.deleteFailed')),
        );
      },
    });
  };

  const usedLine = t('gear.usedOn', { count: dives });
  const retiredOn = item?.retiredAt == null ? null : retiredDate(item.retiredAt);
  const retiredFigures = (date: string) => t('gear.retiredOn', { date, count: dives });

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <BackControl styles={styles} onPress={cancel} />
      <ScrollView
        style={styles.formScroll}
        contentContainerStyle={styles.formScrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.gearHeading}>{t(item === null ? 'gear.newHeading' : 'gear.editHeading')}</Text>
        <FormField
          label={t('gear.name')}
          value={draft.name}
          onChange={(text) => {
            setRefused(false);
            setDraft((current) => ({ ...current, name: text }));
          }}
          scheme={scheme}
        />
        {/* Nothing preselected on a new item; pressing the chosen tile again clears the type, which a
            name-only item is allowed to be. A type a newer build wrote (ruling R7) selects no tile and
            is flagged the way the dive form flags an option it does not know: a plain Save keeps it,
            since `changes()` sends only a type that differs, and picking a tile replaces it. The
            refusal needs a null type, so the two sentences never compete for the one note. */}
        <OptionChips
          label={t('gear.type')}
          value={draft.type}
          options={GEAR_TYPE_VALUES}
          displayLabel={(option) => t(`vocabulary.gearType.${gearTypeOf({ type: option })}`)}
          onChange={(value) => {
            setRefused(false);
            setDraft((current) => ({ ...current, type: value === '' ? null : value }));
          }}
          scheme={scheme}
          layout="tiles"
          icon={gearTileIcon}
        />
        <FieldNote
          message={refused ? t('gear.refusal') : unknownOptionNote(GEAR_TYPE_VALUES, draft.type)}
          scheme={scheme}
        />

        {retiredOn !== null && (
          <Text style={styles.gearStateLine}>
            {counted
              ? t('gear.retiredLine', { figures: retiredFigures(retiredOn) })
              : t('gear.retiredSince', { date: retiredOn })}
          </Text>
        )}
        {item !== null && !retired && counted && dives > 0 && <Text style={styles.gearStateLine}>{usedLine}</Text>}

        {retired && (
          <ActionRow
            styles={styles}
            scheme={scheme}
            label={t('gear.unretire')}
            onPress={() => void save({ retiredAt: null })}
            busy={busy}
          />
        )}
        {retirable && (
          <ActionRow
            styles={styles}
            scheme={scheme}
            label={t('gear.retire')}
            note={counted && dives > 0 ? t('gear.retireNote', { count: dives }) : undefined}
            onPress={() => void save({ retiredAt: new Date().toISOString() })}
            busy={busy}
          />
        )}
        {deletable && (
          <>
            {deleteError !== null && (
              <View style={styles.gearNotice}>
                <Text style={styles.gearNoticeText}>{deleteError}</Text>
              </View>
            )}
            <ActionRow
              styles={styles}
              scheme={scheme}
              label={t('gear.delete')}
              note={t('gear.deleteNote')}
              onPress={confirmDelete}
              busy={busy}
              destroys
            />
          </>
        )}
      </ScrollView>

      {saveError !== null && (
        <View style={styles.pageColumn}>
          <View style={styles.gearNotice}>
            <Text style={styles.gearNoticeText}>{saveError}</Text>
          </View>
        </View>
      )}

      <View style={[styles.formFooter, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable
          style={pressedStyle(styles, 'dim', styles.action)}
          onPress={() => void save()}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={t(item === null ? 'gear.add' : 'gear.save')}
          accessibilityState={{ disabled: busy }}
        >
          <Text style={styles.actionLabel}>{t(item === null ? 'gear.add' : 'gear.save')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One of the page's acts (#5, §0.6): a bordered pill at the content inset, and what it does as a
 * caption under it. The note stands outside the press, so a screen reader still reads it after
 * the control rather than losing it under the control's label. `destroys` mutes the words.
 */
function ActionRow({ styles, scheme, label, note, onPress, busy, destroys = false }: {
  styles: Styles;
  scheme: ColorScheme;
  label: string;
  note?: string;
  onPress: () => void;
  busy: boolean;
  destroys?: boolean;
}) {
  return (
    <View>
      <PillRow scheme={scheme}>
        <OutlinePill label={label} onPress={onPress} scheme={scheme} destroys={destroys} disabled={busy} />
      </PillRow>
      {note !== undefined && <Text style={styles.gearActionNote}>{note}</Text>}
    </View>
  );
}

/** The way out (§0.6): `‹ Cancel`, which writes nothing, and is drawn in the not-found state too. */
function BackControl({ styles, onPress }: { styles: Styles; onPress: () => void }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.formBack)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('back.cancelLabel')}
    >
      <Text style={styles.formBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );
}
