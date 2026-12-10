import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import {
  editPlace,
  fetchPlace,
  hidePlace,
  unhidePlace,
  type AdminPlace,
  type AdminRefusal,
} from '../../cloud/admin';
import type { MapPoint } from '../../domain/mapSites';
import { fieldRows, placeName, shortDate } from '../../format/adminFormat';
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
import { ClusterLabel, FieldRows, PaneHead } from './AdminRows';
import { attempt } from './attempt';
import { MergeChooser } from './MergeChooser';
import { PlaceEditor, suggestibleOf } from './PlaceEditor';
import { PlaceReview, type PlaceRef } from './PlaceReview';
import { placeKicker } from './PlacesList';

type Mode = 'none' | 'edit' | 'merge' | 'hide';
type Act = 'edit' | 'hide' | 'unhide';

const pointOf = (fields: Readonly<Record<string, unknown>>): MapPoint | null => {
  const { latitude, longitude } = fields;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
};

/** *Approved 3 Oct · from <address>*: how and when it became public, and by whom; what the server knows of it. */
function approvedLine(place: AdminPlace): string {
  const who = place.creatorEmail ?? t('admin.places.aDiver');
  const date = shortDate(place.approvedAt);
  if (place.approvedVia === 'existing') return t('admin.places.approvedExisting', { who });
  if (date !== '') {
    if (place.approvedVia === 'import') return t('admin.places.approvedImport', { date });
    if (place.approvedVia === 'trusted') return t('admin.places.approvedTrusted', { date, who });
    return t('admin.places.approvedFrom', { date, who });
  }
  return place.creatorEmail === null ? t('admin.place.fromUnknown') : t('admin.place.from', { who: place.creatorEmail });
}

/** *14 dives point here · 2 open suggestions · 1 research note* (and open reports when there are some). */
function pointsLine(place: AdminPlace): string {
  return [
    t('admin.places.dives', { count: place.dives }),
    t('admin.places.suggestions', { count: place.openSuggestions }),
    ...(place.openReports > 0 ? [t('admin.places.reports', { count: place.openReports })] : []),
    t('admin.places.notes', { count: place.notes.length }),
  ].join(METADATA_SEPARATOR);
}

/** One of the page's acts: *Edit* is the one filled button, the others sit quietly beside it. */
function ActButton({ label, onPress, primary = false, busy }: { label: string; onPress: () => void; primary?: boolean; busy: boolean }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <Pressable
      style={pressedStyle(styles, 'pill', primary ? styles.action : styles.secondaryAction)}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy }}
    >
      <Text style={primary ? styles.actionLabel : styles.secondaryActionLabel}>{label}</Text>
    </Pressable>
  );
}

/**
 * **One place's page** (#56), opened from *Places* (`page:<kind>:<id>`): its facts, map, what points at
 * it, how and when it was approved and by whom — and what the admin may do with it by its status.
 * Public: *Edit* · *Merge into…* · *Hide…* (asks first, with the place's real counts). Hidden: a line
 * on what hiding did, *Unhide* · *Edit*. Merged: a line naming the survivor and *Open <survivor>*.
 * A place still in review is the review pane (*Waiting*'s own `PlaceReview`, with its own acts).
 *
 * An act the server turns away is worded from what the place is now, never a bare "changed"; a place
 * that is gone shows no acts, and every act that went through tells the list (`ctx.changed()`).
 */
export function PlacePage({ item, ctx }: { item: PlaceRef; ctx: AdminSlotContext }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const act = useAdminAct();
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  const query = useAdminQuery<AdminPlace>((client) => fetchPlace(client, item.placeKind, item.id), [item.placeKind, item.id]);
  const [line, setLine] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [mode, setMode] = useState<Mode>('none');

  useEffect(() => {
    if (query.refusal === 'gone') ctxRef.current.changed();
  }, [query.refusal]);

  const leave = (text: string) => {
    setLine(text);
    setLeft(true);
    setMode('none');
    ctxRef.current.changed();
  };

  /** The act went through: say so, look at the place again, and tell the list. */
  const done = (text: string) => {
    setLine(text);
    setMode('none');
    query.reload();
    ctxRef.current.changed();
  };

  /** Words a refusal; a `changed` one looks at the place again first and says what it is now. */
  async function explain(which: Act, shown: string | null, refusal: AdminRefusal) {
    if (refusal === 'gone') return leave(refusalText('gone'));
    if (refusal !== 'changed') {
      // The editor stays, with what was typed, so the admin can fix it and save again.
      setLine(refusalText(refusal));
      if (which !== 'edit') setMode('none');
      return;
    }
    const fresh = await attempt(act, (client) => fetchPlace(client, item.placeKind, item.id));
    if (fresh.kind === 'refused' && fresh.refusal === 'gone') return leave(refusalText('gone'));
    if (fresh.kind !== 'done' || fresh.value === undefined) {
      setLine(refusalText(fresh.kind === 'refused' ? fresh.refusal : 'changed'));
      if (which !== 'edit') setMode('none');
      return;
    }
    const now = fresh.value.status;
    const why =
      now === shown
        ? 'changed'
        : now === 'hidden'
          ? 'hidden'
          : now === 'merged'
            ? 'merged'
            : now === 'pending'
              ? 'review'
              : which === 'unhide'
                ? 'public'
                : 'changed';
    setLine(t(`admin.places.notDone.${which}`, { why: t(`admin.places.why.${why}`) }));
    setMode('none');
    query.reload();
    ctxRef.current.changed();
  }

  async function run(which: Act, place: AdminPlace, call: Parameters<typeof attempt<void>>[1], text: string) {
    setLine(null);
    const result = await attempt(act, call);
    if (result.kind === 'done') return done(text);
    if (result.kind === 'refused') await explain(which, place.status, result.refusal);
  }

  if (query.data === null) {
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine
          text={query.state === 'failed' && query.refusal !== null ? refusalText(query.refusal) : t('admin.places.loading')}
          onRetry={query.state === 'failed' && query.refusal === 'unreachable' ? query.reload : undefined}
        />
      </View>
    );
  }

  const place = query.data;
  // A place in review is decided under Waiting: the same pane, with the same acts.
  if (place.status === 'pending') return <PlaceReview item={item} ctx={ctx} />;

  const gone = left || query.refusal === 'gone';
  const unnamed = item.placeKind === 'center' ? unnamedCenter() : unnamedSite();
  const name = placeName(place.fields) ?? unnamed;
  const pin = pointOf(place.fields);
  const status = place.status;
  const merged = status === 'merged';
  const header = (
    <PaneHead
      kicker={placeKicker(item.placeKind, status)}
      title={name}
      lines={merged ? [approvedLine(place)] : [approvedLine(place), pointsLine(place)]}
    />
  );

  if (mode === 'edit' && !gone) {
    return (
      <View style={styles.adminPane}>
        <ScrollView contentContainerStyle={styles.adminPaneBody}>
          {line !== null && <AdminLine text={line} />}
          {header}
          <PlaceEditor
            key={place.id}
            kind={item.placeKind}
            values={suggestibleOf(item.placeKind, place.fields)}
            nearby={place.nearby}
            busy={act.busy}
            saveLabel={t('admin.places.save')}
            line={t('admin.places.saveLine')}
            onCancel={() => setMode('none')}
            onSave={(changed) => void run('edit', place, (client) => editPlace(client, item.placeKind, place.id, changed), t('admin.places.done.saved'))}
          />
        </ScrollView>
      </View>
    );
  }

  if (mode === 'merge' && !gone) {
    return (
      <MergeChooser
        kind={item.placeKind}
        placeId={place.id}
        nearby={place.nearby}
        name={placeName(place.fields)}
        placeStatus="active"
        dives={place.dives}
        mergedHere={place.mergedHere.length}
        head={
          <>
            {header}
            <AdminMap kind={item.placeKind} pin={pin} nearby={place.nearby} />
          </>
        }
        onMerged={() => done(t('admin.place.done.merged'))}
        onCancel={() => setMode('none')}
        onGone={(text) => {
          setLine(text);
          setMode('none');
          query.reload();
          ctxRef.current.changed();
        }}
      />
    );
  }

  const hideText = [
    t('admin.report.hide.leaves'),
    place.dives > 0 ? t('admin.report.hide.dives', { count: place.dives }) : t('admin.report.hide.noDives'),
    ...(place.openSuggestions > 0 ? [t('admin.places.hide.suggestions', { count: place.openSuggestions })] : []),
    ...(place.openReports > 0 ? [t('admin.places.hide.reports', { count: place.openReports })] : []),
    t('admin.report.hide.erase'),
  ].join(' ');

  const survivorId = place.mergedInto;
  const survivorName = place.mergedIntoName !== null && place.mergedIntoName.trim() !== '' ? place.mergedIntoName : unnamed;
  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {line !== null && <AdminLine text={line} />}
        {status === 'hidden' && !gone && <AdminLine text={t('admin.places.hiddenLine')} />}
        {merged && (
          <AdminLine
            text={
              place.mergedIntoName !== null && place.mergedIntoName.trim() !== ''
                ? t('admin.places.mergedLine', { name: place.mergedIntoName })
                : t('admin.places.mergedLineUnnamed')
            }
          />
        )}
        {header}
        {!merged && (
          <>
            {pin === null && <AdminLine text={t('admin.place.noPosition')} />}
            <AdminMap kind={item.placeKind} pin={pin} nearby={place.nearby} />
            <ClusterLabel text={t('admin.place.thePlace')} />
            <FieldRows rows={fieldRows(item.placeKind, place.fields)} />
          </>
        )}
      </ScrollView>
      {!gone && (status === 'active' || status === 'hidden' || (merged && survivorId !== null)) && (
        <View style={styles.adminActionBar}>
          {status === 'active' && (
            <>
              <ActButton label={t('admin.places.edit')} onPress={() => setMode('edit')} primary busy={act.busy} />
              <ActButton label={t('admin.places.mergeInto')} onPress={() => setMode('merge')} busy={act.busy} />
              <ActButton label={t('admin.places.hideDots')} onPress={() => setMode('hide')} busy={act.busy} />
            </>
          )}
          {status === 'hidden' && (
            <>
              <ActButton
                label={t('admin.places.unhide')}
                onPress={() => void run('unhide', place, (client) => unhidePlace(client, item.placeKind, place.id), t('admin.places.done.unhidden'))}
                primary
                busy={act.busy}
              />
              <ActButton label={t('admin.places.edit')} onPress={() => setMode('edit')} busy={act.busy} />
            </>
          )}
          {merged && survivorId !== null && (
            <ActButton
              label={t('admin.places.openSurvivor', { name: survivorName })}
              onPress={() => ctx.open({ kind: 'place-page', placeKind: item.placeKind, id: survivorId })}
              busy={act.busy}
            />
          )}
        </View>
      )}
      {mode === 'hide' && !gone && (
        <AdminDialog
          title={t('admin.report.hide.title', { name })}
          text={hideText}
          confirm={t('admin.report.hide.confirm')}
          onConfirm={() => void run('hide', place, (client) => hidePlace(client, item.placeKind, place.id), t('admin.places.done.hidden'))}
          onCancel={() => setMode('none')}
          busy={act.busy}
        />
      )}
    </View>
  );
}
