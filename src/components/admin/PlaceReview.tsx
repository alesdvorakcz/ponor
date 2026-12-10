import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import {
  approvePlace,
  fetchDiver,
  fetchPlace,
  fetchQueue,
  markResearch,
  rejectPlace,
  unmarkResearch,
  type AdminPlace,
  type AdminRefusal,
  type Diver,
  type QueueItem,
} from '../../cloud/admin';
import type { MapPoint } from '../../domain/mapSites';
import type { PlaceKind } from '../../domain/placePicker';
import { agoText, distanceText, fieldRows, placeName, shortDate } from '../../format/adminFormat';
import { METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminDialog } from './AdminDialog';
import { AdminLine, refusalText } from './AdminLine';
import { AdminMap } from './AdminMap';
import { AdminNoteField, ClusterLabel, FieldRows, PaneHead } from './AdminRows';
import { attempt } from './attempt';
import { MergeChooser } from './MergeChooser';

/** What the pane needs of the address: the place's kind and id. */
export interface PlaceRef {
  placeKind: PlaceKind;
  id: string;
}

type Why = 'tookBack' | 'public' | 'merged' | 'hidden' | 'noPosition' | 'changed';

/** The longest note a rejection carries (the server's cap). */
export const REJECT_NOTE_MAX = 500;

interface Loaded {
  place: AdminPlace;
  diver: Diver | null;
  /** The queue row of this place, for what only the queue knows (*Listed word*); null when it has left. */
  row: QueueItem | null;
}

const pointOf = (fields: Readonly<Record<string, unknown>>): MapPoint | null => {
  const { latitude, longitude } = fields;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
};

/** Why an act did not go through, said from what the place is now (spec, *What a refusal says*). */
function whyOf(place: AdminPlace, act: 'approve' | 'reject' | 'research'): { why: Why; left: boolean } {
  switch (place.status) {
    case 'active':
      return { why: 'public', left: true };
    case 'merged':
      return { why: 'merged', left: true };
    case 'hidden':
      return { why: 'hidden', left: true };
    default:
      return act === 'approve' && pointOf(place.fields) === null
        ? { why: 'noPosition', left: false }
        : { why: 'changed', left: false };
  }
}

/**
 * **A new place in review, as the board draws it** (#56): the map with its neighbours, who sent it and
 * their record, the place's fields, what the server flagged or knows of its past — and *Approve*,
 * *Merge into…*, *Reject…* and, for a site, *Research first*. Each act is one call; one that the server
 * turns away is worded from what the place is now, and a place that has left the queue (taken back by
 * its creator, decided elsewhere) takes the list's row with it (`ctx.changed()`).
 */
export function PlaceReview({ item, ctx }: { item: PlaceRef; ctx: AdminSlotContext }) {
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
      const place = await fetchPlace(client, item.placeKind, item.id);
      const [row, diver] = await Promise.all([
        fetchQueue(client).then(
          (rows) => rows.find((entry) => entry.item === 'place' && entry.placeId === item.id) ?? null,
          () => null,
        ),
        place.createdBy === null ? Promise.resolve(null) : fetchDiver(client, place.createdBy).catch(() => null),
      ]);
      return { place, diver, row };
    },
    [item.placeKind, item.id],
  );

  const [line, setLine] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [mode, setMode] = useState<'none' | 'reject' | 'merge'>('none');
  const note = useRef('');

  useEffect(() => {
    if (query.refusal === 'gone') ctxRef.current.changed();
  }, [query.refusal]);

  const leave = (text: string) => {
    setLine(text);
    setLeft(true);
    setMode('none');
    ctxRef.current.changed();
  };

  /** Words a refusal; a `changed` one looks at the place again first. */
  async function explain(which: 'approve' | 'reject' | 'research', refusal: AdminRefusal) {
    const said = (why: Why) => t(`admin.place.notDone.${which}`, { why: t(`admin.place.why.${why}`) });
    if (refusal === 'gone') {
      leave(refusalText('gone'));
      return;
    }
    if (refusal !== 'changed') {
      setLine(refusalText(refusal));
      setMode('none');
      return;
    }
    const fresh = await attempt(act, (client) => fetchPlace(client, item.placeKind, item.id));
    if (fresh.kind === 'refused' && fresh.refusal === 'gone') {
      leave(said('tookBack'));
      return;
    }
    if (fresh.kind !== 'done' || fresh.value === undefined) {
      setLine(refusalText(fresh.kind === 'refused' ? fresh.refusal : 'changed'));
      setMode('none');
      return;
    }
    const { why, left: gone } = whyOf(fresh.value, which);
    if (gone) {
      leave(said(why));
      return;
    }
    setLine(said(why));
    setMode('none');
    query.reload();
  }

  async function approve() {
    setLine(null);
    const result = await attempt(act, (client) => approvePlace(client, item.placeKind, item.id));
    if (result.kind === 'done') return leave(t('admin.place.done.approved'));
    if (result.kind === 'refused') await explain('approve', result.refusal);
  }

  async function reject() {
    setLine(null);
    const text = note.current.trim();
    const result = await attempt(act, (client) => rejectPlace(client, item.placeKind, item.id, text === '' ? null : text));
    if (result.kind === 'done') return leave(t('admin.place.done.rejected'));
    if (result.kind === 'refused') await explain('reject', result.refusal);
  }

  async function research(mark: boolean) {
    setLine(null);
    const result = await attempt(act, (client) =>
      mark ? markResearch(client, item.id) : unmarkResearch(client, item.id),
    );
    if (result.kind === 'done') {
      query.reload();
      ctxRef.current.changed();
      return;
    }
    if (result.kind === 'refused') await explain('research', result.refusal);
  }

  if (query.data === null) {
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine
          text={query.state === 'failed' && query.refusal !== null ? refusalText(query.refusal) : t('admin.place.loading')}
          onRetry={query.state === 'failed' && query.refusal === 'unreachable' ? query.reload : undefined}
        />
      </View>
    );
  }

  const { place, diver, row } = query.data;
  const unnamed = item.placeKind === 'center' ? unnamedCenter() : unnamedSite();
  const name = placeName(place.fields) ?? unnamed;
  const inReview = place.status === 'pending';
  const pin = pointOf(place.fields);
  const mine = place.researchRequestedAt !== null;

  const ago = agoText(place.createdAt);
  const fromLine = [
    place.creatorEmail !== null ? t('admin.place.from', { who: place.creatorEmail }) : t('admin.place.fromUnknown'),
    ...(ago === null ? [] : [ago]),
  ].join(METADATA_SEPARATOR);
  const record =
    diver === null
      ? null
      : [
          diver.approved > 0 ? t('admin.place.recordApproved', { count: diver.approved }) : t('admin.place.recordApprovedNone'),
          diver.notAdded > 0 ? t('admin.place.recordNotAdded', { count: diver.notAdded }) : t('admin.place.recordNotAddedNone'),
        ].join(METADATA_SEPARATOR);

  const pills = [
    ...(row?.flagged === true ? [t('admin.pill.listed')] : []),
    ...(place.rejectedAt !== null ? [t('admin.pill.notAddedBefore')] : []),
    ...(mine ? [t('admin.pill.marked')] : []),
  ];

  const canAct = inReview && !left;
  const header = (
    <PaneHead
      kicker={t(item.placeKind === 'center' ? 'admin.place.kickerCentre' : 'admin.place.kickerSite')}
      title={name}
      lines={record === null ? [fromLine] : [fromLine, record]}
      pills={pills}
    />
  );
  const mapCard = <AdminMap kind={item.placeKind} pin={pin} nearby={place.nearby} />;

  if (mode === 'merge') {
    return (
      <MergeChooser
        kind={item.placeKind}
        placeId={item.id}
        nearby={place.nearby}
        name={placeName(place.fields)}
        placeStatus="pending"
        dives={place.dives}
        mergedHere={place.mergedHere.length}
        head={
          <>
            {header}
            {mapCard}
          </>
        }
        onMerged={() => leave(t('admin.place.done.merged'))}
        onCancel={() => setMode('none')}
        onGone={leave}
      />
    );
  }


  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {line !== null && <AdminLine text={line} />}
        {!inReview && !left && <AdminLine text={t('admin.place.notInReview')} />}
        {header}
        {row?.flagged === true && <AdminLine text={t('admin.place.listedWord')} />}
        {place.rejectedAt !== null && (
          <AdminLine
            text={
              place.rejectionNote !== null && place.rejectionNote.trim() !== ''
                ? t('admin.place.rejectedBefore', { date: shortDate(place.rejectedAt), note: place.rejectionNote })
                : t('admin.place.rejectedBeforeNoNote', { date: shortDate(place.rejectedAt) })
            }
          />
        )}
        {mine && <AdminLine text={t('admin.place.researchMarked', { date: shortDate(place.researchRequestedAt) })} />}
        {pin === null && <AdminLine text={t('admin.place.noPosition')} />}
        {mapCard}
        <ClusterLabel text={t('admin.place.nearby')} />
        {place.nearby.length === 0 ? (
          <Text style={styles.adminRowSub}>{t('admin.place.nearbyNone')}</Text>
        ) : (
          <View>
            {place.nearby.map((near) => (
              <View key={near.id} style={styles.adminFieldRow}>
                <Text style={styles.adminNearName}>{near.name ?? unnamed}</Text>
                <Text style={styles.adminNearMeta}>
                  {t(near.status === 'active' ? 'admin.place.nbPublic' : 'admin.place.nbReview')}
                </Text>
                <Text style={styles.adminNearDistance}>{distanceText(near.distanceM)}</Text>
              </View>
            ))}
          </View>
        )}
        <ClusterLabel text={t('admin.place.thePlace')} />
        <FieldRows rows={fieldRows(item.placeKind, place.fields)} />
      </ScrollView>
      {canAct && (
        <View style={styles.adminActionBar}>
          <Pressable
            style={pressedStyle(styles, 'pill', styles.action)}
            onPress={() => void approve()}
            disabled={act.busy}
            accessibilityRole="button"
            accessibilityLabel={t('admin.place.approve')}
            accessibilityState={{ disabled: act.busy }}
          >
            <Text style={styles.actionLabel}>{t('admin.place.approve')}</Text>
          </Pressable>
          <Pressable
            style={pressedStyle(styles, 'pill', styles.secondaryAction)}
            onPress={() => setMode('merge')}
            disabled={act.busy}
            accessibilityRole="button"
            accessibilityLabel={t('admin.place.mergeInto')}
          >
            <Text style={styles.secondaryActionLabel}>{t('admin.place.mergeInto')}</Text>
          </Pressable>
          <Pressable
            style={pressedStyle(styles, 'pill', styles.secondaryAction)}
            onPress={() => {
              note.current = '';
              setMode('reject');
            }}
            disabled={act.busy}
            accessibilityRole="button"
            accessibilityLabel={t('admin.place.rejectDots')}
          >
            <Text style={styles.secondaryActionLabel}>{t('admin.place.rejectDots')}</Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          {item.placeKind === 'site' && (
            <Pressable
              style={pressedStyle(styles, 'dim', styles.adminTextAction)}
              onPress={() => void research(!mine)}
              disabled={act.busy}
              accessibilityRole="button"
              accessibilityLabel={t(mine ? 'admin.place.unmark' : 'admin.place.researchFirst')}
            >
              <Text style={styles.secondaryActionLabel}>{t(mine ? 'admin.place.unmark' : 'admin.place.researchFirst')}</Text>
            </Pressable>
          )}
        </View>
      )}
      {mode === 'reject' && (
        <AdminDialog
          title={t('admin.place.reject.title', { name })}
          text={t('admin.place.reject.text')}
          confirm={t('admin.place.reject.confirm')}
          onConfirm={() => void reject()}
          onCancel={() => setMode('none')}
          busy={act.busy}
        >
          <AdminNoteField
            label={t('admin.place.reject.label')}
            max={REJECT_NOTE_MAX}
            onChange={(text) => {
              note.current = text;
            }}
          />
        </AdminDialog>
      )}
    </View>
  );
}
