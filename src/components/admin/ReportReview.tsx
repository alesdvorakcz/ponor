import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import {
  AdminCallError,
  closeReport,
  editPlace,
  fetchPlace,
  hidePlace,
  refusalOf,
  type AdminPlace,
  type AdminRefusal,
  type QueueItem,
} from '../../cloud/admin';
import type { MapPoint } from '../../domain/mapSites';
import { agoText, fieldRows, placeName } from '../../format/adminFormat';
import { METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT, type TranslationKey } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminDialog } from './AdminDialog';
import { AdminLine, refusalText } from './AdminLine';
import { AdminMap } from './AdminMap';
import { ClusterLabel, FieldRows, PaneHead } from './AdminRows';
import { attempt } from './attempt';
import { PlaceEditor, suggestibleOf } from './PlaceEditor';
import { findQueued, type EditRef } from './SuggestionReview';

interface Loaded {
  row: QueueItem;
  /** `null` when the place is gone. */
  place: AdminPlace | null;
}

const REASONS: readonly string[] = ['offensive', 'spam', 'personal', 'other'];

const pointOf = (fields: Readonly<Record<string, unknown>>): MapPoint | null => {
  const { latitude, longitude } = fields;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
};

/**
 * **A report, as the board draws it** (#56): its reason, the reporter's note and address, the place's
 * fields — and what the place needs: *Clean the text* (the place editor; saving edits the place and
 * closes the report as done), *Hide…* (asks first; hiding closes the report itself) or *Dismiss*. A
 * report on a place already hidden, merged or gone has one thing left: *Close as done*.
 */
export function ReportReview({ item, ctx }: { item: EditRef; ctx: AdminSlotContext }) {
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
      const row = await findQueued(client, 'report', item.id);
      const place = await fetchPlace(client, item.placeKind, row.placeId).catch((error: unknown) => {
        if (error instanceof AdminCallError ? error.refusal === 'gone' : refusalOf(error) === 'gone') return null;
        throw error;
      });
      return { row, place };
    },
    [item.placeKind, item.id],
  );

  const [line, setLine] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [mode, setMode] = useState<'none' | 'clean' | 'hide'>('none');

  useEffect(() => {
    if (query.refusal === 'gone') ctxRef.current.changed();
  }, [query.refusal]);

  const leave = (text: string) => {
    setLine(text);
    setLeft(true);
    setMode('none');
    ctxRef.current.changed();
  };

  /** Words a refusal; a `changed` one looks at the queue again first. */
  async function explain(which: 'clean' | 'hide' | 'dismiss' | 'close', refusal: AdminRefusal) {
    const said = (why: 'closed' | 'changed' | 'hidden' | 'merged') => t(`admin.report.notDone.${which}`, { why: t(`admin.report.why.${why}`) });
    if (refusal === 'gone') return leave(refusalText('gone'));
    if (refusal !== 'changed') {
      // The editor stays, with what was typed, so the admin can fix it and save again.
      setLine(refusalText(refusal));
      if (which !== 'clean') setMode('none');
      return;
    }
    const fresh = await attempt(act, (client) => findQueued(client, 'report', item.id));
    if (fresh.kind === 'refused' && fresh.refusal === 'gone') return leave(said('closed'));
    const status = fresh.kind === 'done' ? fresh.value?.placeStatus : null;
    setLine(
      fresh.kind === 'refused'
        ? refusalText(fresh.refusal)
        : said(status === 'hidden' || status === 'merged' ? status : 'changed'),
    );
    setMode('none');
    query.reload();
  }

  async function close(outcome: 'acted' | 'dismissed') {
    setLine(null);
    const which = outcome === 'acted' ? 'close' : 'dismiss';
    const result = await attempt(act, (client) => closeReport(client, item.id, outcome));
    if (result.kind === 'done') return leave(t(outcome === 'acted' ? 'admin.report.done.closed' : 'admin.report.done.dismissed'));
    if (result.kind === 'refused') await explain(which, result.refusal);
  }

  async function hide(place: AdminPlace) {
    setLine(null);
    const result = await attempt(act, (client) => hidePlace(client, item.placeKind, place.id));
    if (result.kind === 'done') return leave(t('admin.report.done.hidden'));
    if (result.kind === 'refused') await explain('hide', result.refusal);
  }

  async function clean(place: AdminPlace, changed: Record<string, unknown>) {
    setLine(null);
    const edit = await attempt(act, (client) => editPlace(client, item.placeKind, place.id, changed));
    if (edit.kind === 'refused') return explain('clean', edit.refusal);
    if (edit.kind !== 'done') return;
    const closed = await attempt(act, (client) => closeReport(client, item.id, 'acted'));
    if (closed.kind === 'done') return leave(t('admin.report.done.cleaned'));
    // The edit stays; say that the report is still open, and why.
    setMode('none');
    setLine(t('admin.report.savedNotClosed', { why: closed.kind === 'refused' ? refusalText(closed.refusal) : refusalText('changed') }));
    if (closed.kind === 'refused' && closed.refusal === 'gone') setLeft(true);
    query.reload();
    ctxRef.current.changed();
  }

  if (query.data === null) {
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine
          text={query.state === 'failed' && query.refusal !== null ? refusalText(query.refusal) : t('admin.report.loading')}
          onRetry={query.state === 'failed' && query.refusal === 'unreachable' ? query.reload : undefined}
        />
      </View>
    );
  }

  const { row, place } = query.data;
  const unnamed = item.placeKind === 'center' ? unnamedCenter() : unnamedSite();
  const name = row.name ?? (place === null ? null : placeName(place.fields)) ?? unnamed;
  const live = place !== null && row.placeStatus !== null && row.placeStatus !== 'hidden' && row.placeStatus !== 'merged';
  const why = place === null || row.placeStatus === null ? 'gone' : row.placeStatus === 'merged' ? 'merged' : 'hidden';

  const reason = row.reason !== null && REASONS.includes(row.reason) ? t(`report.reason.${row.reason}` as TranslationKey) : null;
  const base = t(item.placeKind === 'center' ? 'admin.waiting.kicker.reportCentre' : 'admin.waiting.kicker.reportSite');
  const ago = agoText(row.createdAt);
  const from = [
    row.diverEmail !== null ? t('admin.place.from', { who: row.diverEmail }) : t('admin.place.fromUnknown'),
    ...(ago === null ? [] : [ago]),
  ].join(METADATA_SEPARATOR);
  const noteText = row.note !== null && row.note.trim() !== '' ? row.note : null;

  const hideText =
    place === null
      ? ''
      : [
          t('admin.report.hide.leaves'),
          place.dives > 0 ? t('admin.report.hide.dives', { count: place.dives }) : t('admin.report.hide.noDives'),
          place.openSuggestions > 0
            ? t('admin.report.hide.suggestions', { count: place.openSuggestions })
            : t('admin.report.hide.noSuggestions'),
          t('admin.report.hide.erase'),
        ].join(' ');

  const header = (
    <PaneHead kicker={reason === null ? base : [base, reason].join(METADATA_SEPARATOR)} title={name} lines={[from]} />
  );

  if (mode === 'clean' && place !== null) {
    return (
      <View style={styles.adminPane}>
        <ScrollView contentContainerStyle={styles.adminPaneBody}>
          {line !== null && <AdminLine text={line} />}
          <AdminLine text={t('admin.report.cleanLine')} />
          {header}
          <PlaceEditor
            key={place.id}
            kind={item.placeKind}
            values={suggestibleOf(item.placeKind, place.fields)}
            nearby={place.nearby}
            busy={act.busy}
            saveLabel={t('admin.report.saveClose')}
            onCancel={() => setMode('none')}
            onSave={(changed) => void clean(place, changed)}
          />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {line !== null && <AdminLine text={line} />}
        {!live && !left && <AdminLine text={t(`admin.report.line.${why}` as TranslationKey)} />}
        {header}
        <ClusterLabel text={t('admin.report.theirNote')} />
        <Text style={noteText === null ? styles.adminHeadLine : styles.adminFieldValue}>{noteText ?? t('admin.report.none')}</Text>
        {place !== null && (
          <>
            <AdminMap kind={item.placeKind} pin={pointOf(place.fields)} nearby={place.nearby} />
            <ClusterLabel text={t('admin.place.thePlace')} />
            <FieldRows rows={fieldRows(item.placeKind, place.fields)} />
          </>
        )}
      </ScrollView>
      {!left && (
        <View style={styles.adminActionBar}>
          {live ? (
            <>
              <Pressable
                style={pressedStyle(styles, 'pill', styles.action)}
                onPress={() => setMode('clean')}
                disabled={act.busy}
                accessibilityRole="button"
                accessibilityLabel={t('admin.report.clean')}
              >
                <Text style={styles.actionLabel}>{t('admin.report.clean')}</Text>
              </Pressable>
              <Pressable
                style={pressedStyle(styles, 'pill', styles.secondaryAction)}
                onPress={() => setMode('hide')}
                disabled={act.busy}
                accessibilityRole="button"
                accessibilityLabel={t(item.placeKind === 'center' ? 'admin.report.hideCentre' : 'admin.report.hideSite')}
              >
                <Text style={styles.secondaryActionLabel}>
                  {t(item.placeKind === 'center' ? 'admin.report.hideCentre' : 'admin.report.hideSite')}
                </Text>
              </Pressable>
              <View style={{ flex: 1 }} />
              <Pressable
                style={pressedStyle(styles, 'dim', styles.adminTextAction)}
                onPress={() => void close('dismissed')}
                disabled={act.busy}
                accessibilityRole="button"
                accessibilityLabel={t('admin.report.dismiss')}
              >
                <Text style={styles.secondaryActionLabel}>{t('admin.report.dismiss')}</Text>
              </Pressable>
            </>
          ) : (
            <Pressable
              style={pressedStyle(styles, 'pill', styles.action)}
              onPress={() => void close('acted')}
              disabled={act.busy}
              accessibilityRole="button"
              accessibilityLabel={t('admin.report.closeDone')}
            >
              <Text style={styles.actionLabel}>{t('admin.report.closeDone')}</Text>
            </Pressable>
          )}
        </View>
      )}
      {mode === 'hide' && place !== null && (
        <AdminDialog
          title={t('admin.report.hide.title', { name })}
          text={hideText}
          confirm={t('admin.report.hide.confirm')}
          onConfirm={() => void hide(place)}
          onCancel={() => setMode('none')}
          busy={act.busy}
        />
      )}
    </View>
  );
}
