import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import {
  AdminCallError,
  applyEdit,
  fetchDiver,
  fetchPlace,
  fetchQueue,
  refusalOf,
  rejectEdit,
  type AdminPlace,
  type AdminRefusal,
  type Diver,
  type QueueItem,
} from '../../cloud/admin';
import type { MapPoint } from '../../domain/mapSites';
import type { PlaceKind } from '../../domain/placePicker';
import { agoText, compareRows, placeName, shortDate } from '../../format/adminFormat';
import { METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT, type TranslationKey } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminLine, refusalText } from './AdminLine';
import { AdminMap } from './AdminMap';
import { ClusterLabel, CompareCellView, PaneHead } from './AdminRows';
import { attempt } from './attempt';
import { PlaceEditor, suggestibleOf } from './PlaceEditor';

/** What the pane needs of the address: the place's kind and the suggestion's edit id. */
export interface EditRef {
  placeKind: PlaceKind;
  id: string;
}

interface Loaded {
  row: QueueItem;
  /** `null` when the place is gone. */
  place: AdminPlace | null;
  diver: Diver | null;
}

/** The queue row of one suggestion or report, found by its edit id; the way a pane learns it has left the queue. */
export async function findQueued(
  client: Parameters<Parameters<typeof useAdminQuery>[0]>[0],
  item: 'suggestion' | 'report',
  editId: string,
): Promise<QueueItem> {
  const row = (await fetchQueue(client)).find((entry) => entry.item === item && entry.editId === editId);
  if (row === undefined) throw new AdminCallError('admin_queue', { code: 'P0002' });
  return row;
}

const pointOf = (fields: Readonly<Record<string, unknown>>): MapPoint | null => {
  const { latitude, longitude } = fields;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
};

/**
 * **A suggestion, as the board draws it** (#56): who sent it and what they have sent before, the map,
 * *Field · Now · Suggested* for exactly the fields it names, and the diver's note. *Apply* writes the
 * diver's values; *Change, then apply* opens the place editor on them and applies the admin's values of
 * the same keys; *Reject* closes it. The origin is said in the kicker — a diver, a late edit by the
 * place's creator, or the OpenStreetMap import (which has no diver and no note).
 */
export function SuggestionReview({ item, ctx }: { item: EditRef; ctx: AdminSlotContext }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const act = useAdminAct();
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  const query = useAdminQuery<Loaded>(
    async (client) => {
      const row = await findQueued(client, 'suggestion', item.id);
      const [place, diver] = await Promise.all([
        fetchPlace(client, item.placeKind, row.placeId).catch((error: unknown) => {
          if (error instanceof AdminCallError ? error.refusal === 'gone' : refusalOf(error) === 'gone') return null;
          throw error;
        }),
        row.diver === null ? Promise.resolve(null) : fetchDiver(client, row.diver).catch(() => null),
      ]);
      return { row, place, diver };
    },
    [item.placeKind, item.id],
  );

  const [line, setLine] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    if (query.refusal === 'gone') ctxRef.current.changed();
  }, [query.refusal]);

  const leave = (text: string) => {
    setLine(text);
    setLeft(true);
    setChanging(false);
    ctxRef.current.changed();
  };

  /** Words a refusal; a `changed` one looks at the queue again first. */
  async function explain(which: 'apply' | 'reject', refusal: AdminRefusal) {
    const said = (why: 'decided' | 'changed' | 'hidden' | 'merged') => t(`admin.suggestion.notDone.${which}`, { why: t(`admin.suggestion.why.${why}`) });
    if (refusal === 'gone') return leave(refusalText('gone'));
    if (refusal !== 'changed') {
      setLine(refusalText(refusal));
      return;
    }
    const fresh = await attempt(act, (client) => findQueued(client, 'suggestion', item.id));
    if (fresh.kind === 'refused' && fresh.refusal === 'gone') return leave(said('decided'));
    if (fresh.kind !== 'done') {
      setLine(fresh.kind === 'refused' ? refusalText(fresh.refusal) : refusalText('changed'));
      return;
    }
    const status = fresh.value?.placeStatus;
    setLine(said(status === 'hidden' || status === 'merged' ? status : 'changed'));
    query.reload();
  }

  async function decide(which: 'apply' | 'reject', fields: Record<string, unknown> | null = null) {
    setLine(null);
    const result = await attempt(act, (client) =>
      which === 'apply' ? applyEdit(client, item.placeKind, item.id, fields) : rejectEdit(client, item.placeKind, item.id),
    );
    if (result.kind === 'done') return leave(t(which === 'apply' ? 'admin.suggestion.done.applied' : 'admin.suggestion.done.rejected'));
    if (result.kind === 'refused') await explain(which, result.refusal);
  }

  if (query.data === null) {
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine
          text={query.state === 'failed' && query.refusal !== null ? refusalText(query.refusal) : t('admin.suggestion.loading')}
          onRetry={query.state === 'failed' && query.refusal === 'unreachable' ? query.reload : undefined}
        />
      </View>
    );
  }

  const { row, place, diver } = query.data;
  const unnamed = item.placeKind === 'center' ? unnamedCenter() : unnamedSite();
  const name = (place === null ? null : placeName(place.fields)) ?? row.name ?? unnamed;
  const live = place !== null && row.placeStatus !== 'hidden' && row.placeStatus !== 'merged';
  const notLive =
    live
      ? null
      : place === null
        ? t('admin.suggestion.line.gone')
        : row.placeStatus === 'merged'
          ? place.mergedIntoName !== null
            ? t('admin.suggestion.line.mergedInto', { name: place.mergedIntoName })
            : t('admin.suggestion.line.merged')
          : t('admin.suggestion.line.hidden');
  const origin = row.origin === 'late edit' ? 'late' : row.origin === 'import' ? 'import' : 'diver';
  const kickerKey = `admin.suggestion.${item.placeKind === 'center' ? 'kickerCentre' : 'kickerSite'}.${origin}` as TranslationKey;

  const ago = agoText(row.createdAt);
  const from =
    origin === 'import'
      ? t('admin.suggestion.fromImport', { date: shortDate(row.createdAt) })
      : [
          row.diverEmail !== null ? t('admin.place.from', { who: row.diverEmail }) : t('admin.place.fromUnknown'),
          ...(ago === null ? [] : [ago]),
          ...(origin === 'late' ? [t('admin.suggestion.itsCreator')] : []),
        ].join(METADATA_SEPARATOR);
  const decided = diver === null ? 0 : Math.max(0, diver.suggestions - diver.suggestionsOpen);
  const record =
    origin !== 'diver' || diver === null
      ? null
      : decided === 0
        ? t('admin.suggestion.recordNone')
        : t('admin.suggestion.record', { count: decided, applied: diver.suggestionsApplied });

  // The editor is drawn only while the place can still take the values: a place hidden, merged or gone
  // meanwhile puts the pane back to the table, with Reject its only act.
  const editing = changing && live;

  const rows = compareRows(item.placeKind, row.proposed, row.current, place?.fields ?? {});
  const lead =
    editing ? t('admin.suggestion.changeLine') : origin === 'late' ? t('admin.suggestion.lateLine') : origin === 'import' ? t('admin.suggestion.importLine') : null;
  const noteText = row.note !== null && row.note.trim() !== '' ? row.note : null;
  const pin = place === null ? null : pointOf(place.fields);

  // The values the editor opens on: the place's, with the diver's over them.
  const seed = { ...(place === null ? {} : suggestibleOf(item.placeKind, place.fields)), ...(row.proposed ?? {}) };
  const suggestedKeys = Object.keys(row.proposed ?? {});

  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {line !== null && <AdminLine text={line} />}
        {notLive !== null && !left && <AdminLine text={notLive} />}
        {lead !== null && <AdminLine text={lead} />}
        <PaneHead kicker={t(kickerKey)} title={name} lines={record === null ? [from] : [from, record]} pills={row.flagged ? [t('admin.pill.listed')] : []} />
        {editing && place !== null ? (
          <PlaceEditor
            key={place.id}
            kind={item.placeKind}
            values={seed}
            nearby={place.nearby}
            only={suggestedKeys}
            compareWith={{ ...place.fields, ...(row.current ?? {}) }}
            busy={act.busy}
            saveLabel={t('admin.suggestion.applyYours')}
            onCancel={() => setChanging(false)}
            onSave={(changed) => {
              const fields: Record<string, unknown> = {};
              for (const key of suggestedKeys) fields[key] = Object.hasOwn(changed, key) ? changed[key] : seed[key];
              void decide('apply', fields);
            }}
          />
        ) : (
          <>
            <AdminMap kind={item.placeKind} pin={pin} nearby={place?.nearby ?? []} />
            <View>
              <View style={styles.adminCompareHead}>
                <Text style={styles.adminCompareHeadFirst}>{t('admin.suggestion.field')}</Text>
                <Text style={styles.adminCompareHeadCell}>{t('admin.suggestion.now')}</Text>
                <Text style={styles.adminCompareHeadCell}>{t('admin.suggestion.suggested')}</Text>
              </View>
              {rows.map((entry) => (
                <View key={entry.field} style={styles.adminFieldRow}>
                  <Text style={styles.adminFieldLabel}>{entry.label}</Text>
                  <CompareCellView cell={entry.now} muted />
                  <CompareCellView cell={entry.suggested} />
                </View>
              ))}
            </View>
            {origin !== 'import' && (
              <>
                <ClusterLabel text={t('admin.suggestion.diverNote')} />
                <Text style={noteText === null ? styles.adminHeadLine : styles.adminFieldValue}>{noteText ?? t('admin.suggestion.none')}</Text>
              </>
            )}
          </>
        )}
      </ScrollView>
      {!left && !editing && (
        <View style={styles.adminActionBar}>
          {live && (
            <>
              <Pressable
                style={pressedStyle(styles, 'pill', styles.action)}
                onPress={() => void decide('apply')}
                disabled={act.busy}
                accessibilityRole="button"
                accessibilityLabel={t('admin.suggestion.apply')}
                accessibilityState={{ disabled: act.busy }}
              >
                <Text style={styles.actionLabel}>{t('admin.suggestion.apply')}</Text>
              </Pressable>
              <Pressable
                style={pressedStyle(styles, 'pill', styles.secondaryAction)}
                onPress={() => setChanging(true)}
                disabled={act.busy}
                accessibilityRole="button"
                accessibilityLabel={t('admin.suggestion.changeApply')}
              >
                <Text style={styles.secondaryActionLabel}>{t('admin.suggestion.changeApply')}</Text>
              </Pressable>
            </>
          )}
          <Pressable
            style={pressedStyle(styles, 'pill', styles.secondaryAction)}
            onPress={() => void decide('reject')}
            disabled={act.busy}
            accessibilityRole="button"
            accessibilityLabel={t('admin.suggestion.reject')}
          >
            <Text style={styles.secondaryActionLabel}>{t('admin.suggestion.reject')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
