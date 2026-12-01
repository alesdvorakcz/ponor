import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConditionIcon, gearIcon } from '../components/ConditionIcon';
import { FieldNote } from '../components/FieldNote';
import { FormField } from '../components/FormField';
import { OptionChips } from '../components/OptionChips';
import { db } from '../db/client';
import { createGearItem, softDeleteGearItem, updateGearItem, type GearItemPatch } from '../db/gearItems';
import { useGearItems, useGearUse } from '../db/useGearItems';
import { localDateToCalendarDate } from '../domain/datetime';
import { unknownOptionNote } from '../domain/diveFormSchema';
import { gearRefusal, gearTypeOf } from '../domain/gear';
import { GEAR_TYPE_VALUES, type GearItem } from '../domain/types';
import { formatDiveDate } from '../format/display';
import { t, useT } from '../i18n';
import { completeGearPick, forgetGearPick } from '../navigation/gearPick';
import { backToSettings } from '../navigation/leaveScreen';
import { confirmDestructive } from '../platform/confirmDestructive';
import { resolveScheme } from '../theme/resolve';
import { makeStyles, screenTopInset, type Styles } from '../theme/styles';

const METADATA_SEPARATOR = ' · ';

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
 * for one **no dive of any status holds**. Delete is offered only when the count has *answered*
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
  if (draft.sourceId !== (item?.id ?? null)) setDraft(draftFor(item));

  const [refused, setRefused] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // §10's in-flight guard: the ref turns the second tap of a double-tap away before it reaches the
  // repository, `busy` is only how that is shown.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const leave = () => {
    if (token !== undefined) forgetGearPick(token);
    backToSettings();
  };

  if (mode === 'edit' && item === null) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} onPress={leave} />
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
  const holders = (item !== null && use.get(item.id)?.holders) || 0;
  const retired = item?.retiredAt != null;
  // Ruling R5: Delete needs a count that answered AND said nobody holds the item.
  const deletable = item !== null && counted && holders === 0;
  const retirable = item !== null && !retired && !(counted && holders === 0);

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
    if (busyRef.current) return;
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
          if (token !== undefined) completeGearPick(token, created.id);
          else backToSettings();
        } else {
          await updateGearItem(db, item.id, { ...patch, ...extra });
          backToSettings();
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
            backToSettings();
          },
          () => setDeleteError(t('gear.deleteFailed')),
        );
      },
    });
  };

  // Dives only plans hold, said after the logged figure on both lines: they are why an item on
  // *0 dives* still offers no Delete.
  const plannedOnly = holders - dives;
  const planned = plannedOnly > 0 ? [t('gear.plannedToo', { count: plannedOnly })] : [];
  const usedLine = [t('gear.usedOn', { count: dives }), ...planned].join(METADATA_SEPARATOR);
  const retiredOn = item?.retiredAt == null ? null : retiredDate(item.retiredAt);
  const retiredFigures = (date: string) =>
    [t('gear.retiredOn', { date, count: dives }), ...planned].join(METADATA_SEPARATOR);

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <BackControl styles={styles} onPress={leave} />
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
        {item !== null && !retired && counted && holders > 0 && <Text style={styles.gearStateLine}>{usedLine}</Text>}

        {retired && (
          <ActionRow
            styles={styles}
            label={t('gear.unretire')}
            onPress={() => void save({ retiredAt: null })}
            busy={busy}
          />
        )}
        {retirable && (
          <ActionRow
            styles={styles}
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
              label={t('gear.delete')}
              note={t('gear.deleteNote')}
              onPress={confirmDelete}
              busy={busy}
            />
          </>
        )}
      </ScrollView>

      {saveError !== null && (
        <View style={styles.gearNotice}>
          <Text style={styles.gearNoticeText}>{saveError}</Text>
        </View>
      )}

      <View style={[styles.formFooter, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable
          style={styles.action}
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
 * One of the page's actions as the board *My gear* draws it (strip 4): a block on the field rows'
 * hairline, the label in ink at the leading edge of a 48 row, and what the action does under it.
 * The note stands outside the press, so a screen reader still reads it after the control rather
 * than losing it under the control's label.
 */
function ActionRow({ styles, label, note, onPress, busy }: {
  styles: Styles;
  label: string;
  note?: string;
  onPress: () => void;
  busy: boolean;
}) {
  return (
    <View style={styles.gearAction}>
      <Pressable
        style={styles.gearActionRow}
        onPress={onPress}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: busy }}
      >
        <Text style={styles.gearActionLabel}>{label}</Text>
      </Pressable>
      {note !== undefined && <Text style={styles.gearActionNote}>{note}</Text>}
    </View>
  );
}

/** The way out (§0.6): `‹ Cancel`, which writes nothing, and is drawn in the not-found state too. */
function BackControl({ styles, onPress }: { styles: Styles; onPress: () => void }) {
  return (
    <Pressable
      style={styles.formBack}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('back.cancelLabel')}
    >
      <Text style={styles.formBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );
}
