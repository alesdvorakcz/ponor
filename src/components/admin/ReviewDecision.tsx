import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View, useColorScheme } from 'react-native';

import {
  dismissReview,
  diverWord,
  fetchDiver,
  fetchReview,
  hideReview,
  showReview,
  suspendDiver,
  type AdminDiverDetail,
  type AdminRefusal,
  type AdminReview,
} from '../../cloud/admin';
import type { ReviewUpdate } from '../../cloud/reviews';
import type { PlaceKind } from '../../domain/placePicker';
import { agoText, ageText, shortDate } from '../../format/adminFormat';
import { METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { resolveScheme } from '../../theme/resolve';
import { useStyles } from '../../theme/useStyles';
import { ActionButton } from '../ActionButton';
import { ReviewCard } from '../ReviewCard';
import { AdminDialog } from './AdminDialog';
import { AdminLine, refusalText } from './AdminLine';
import { AdminNoteField, ClusterLabel, PaneHead } from './AdminRows';
import { AdminWaiting } from './AdminWaiting';
import { attempt } from './attempt';
import { SuspendDialog } from './SuspendDialog';

/** How long a reason can be; the server's limit. */
export const REASON_MAX = 500;

interface Loaded {
  review: AdminReview;
  /** Null when their page could not be read: the review can be decided without it, a suspension cannot. */
  writer: AdminDiverDetail | null;
}

/** What is being hidden: the review, or one update under it. `words` are the ones on the screen. */
interface Hiding {
  words: string | null;
  update: string | undefined;
}

const REPORT_REASONS = ['offensive', 'spam', 'personal', 'other'] as const;
const reasonOf = (reason: string | null): string => t(`report.reason.${REPORT_REASONS.find((known) => known === reason) ?? 'other'}`);

/**
 * **A review the admin decides on** (#43, the board's strip 9), opened from *Waiting* by its own id, or
 * from its writer's page: what somebody reported or what a listed word stopped, the writer's record, the
 * review as others read it, and the reports' notes.
 *
 * What can be done follows from where the review stands: a held one is shown or hidden, a reported one is
 * hidden or its reports dismissed, a hidden one is shown again. An update under it is decided by itself,
 * right where it stands. Hiding always asks for a reason, which the writer reads. After an act the review
 * is read again and stays open, so a mistake is taken back where it was made.
 *
 * Every act carries the words on this screen: the server answers words changed since as a change, and
 * nothing goes out, or disappears, unseen. *Dismiss* names the reports on the screen for the same reason. A
 * press the server never heard leaves the dialog open with the reason as typed.
 */
export function ReviewDecision({ item, ctx }: { item: { placeKind: PlaceKind; id: string }; ctx: AdminSlotContext }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const act = useAdminAct();
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  const query = useAdminQuery<Loaded>(
    async (client) => {
      const review = await fetchReview(client, item.id);
      const writer = review.writer === null ? null : await fetchDiver(client, review.writer.userId).catch(() => null);
      return { review, writer };
    },
    [item.id],
  );

  const [line, setLine] = useState<string | null>(null);
  const [hiding, setHiding] = useState<Hiding | null>(null);
  const [reason, setReason] = useState('');
  // The diver as they were when the dialog opened: reading the review again does not take it away.
  const [suspending, setSuspending] = useState<AdminDiverDetail | null>(null);

  useEffect(() => {
    if (query.refusal === 'gone') ctxRef.current.changed();
  }, [query.refusal]);

  /** One act on the review: says how it went, reads the review again, and tells the list. */
  async function decide(name: string, done: string, notDone: 'show' | 'hide' | 'dismiss' | 'suspend', call: Parameters<typeof attempt>[1]) {
    setLine(null);
    const outcome = await attempt(act, call, name);
    if (outcome.kind === 'ignored') return;
    // Nothing was decided about the review itself: whatever was typed stays, to be sent again.
    const keepsDialog = outcome.kind === 'refused' && (outcome.refusal === 'unreachable' || outcome.refusal === 'invalid');
    if (!keepsDialog) {
      setHiding(null);
      setSuspending(null);
    }
    if (outcome.kind === 'done') setLine(done);
    else setLine(t(`admin.review.notDone.${notDone}`, { why: whyText(outcome.refusal) }));
    if (outcome.kind === 'done' || outcome.refusal === 'changed' || outcome.refusal === 'gone') {
      query.reload();
      ctxRef.current.changed();
    }
  }

  const askToHide = (next: Hiding) => {
    setLine(null);
    setReason('');
    setHiding(next);
  };

  if (query.data === null || query.refusal === 'gone') {
    if (query.refusal === null) return <AdminWaiting text={t('admin.review.loading')} />;
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine
          text={query.refusal === 'gone' ? t('admin.review.gone') : refusalText(query.refusal)}
          onRetry={query.refusal === 'unreachable' ? query.reload : undefined}
        />
      </View>
    );
  }

  const { review: loaded, writer } = query.data;
  const { review, place, reports } = loaded;
  const state = review.standing?.state ?? 'public';
  const reported = reports.length > 0;
  const suspended = loaded.writer !== null && loaded.writer.suspendedAt !== null;
  const byline = loaded.writer === null ? null : diverWord(loaded.writer.username, loaded.writer.email);
  const who = byline ?? t('review.aDiver');
  const heldUpdate = review.updates.some((update) => update.standing?.state === 'held');
  // Whether others read the review once it is public: what else can keep it from them is said on this page.
  const readable = !suspended && place.status === 'active';
  const asked = suspended ? null : suspending;
  const name = place.name ?? (item.placeKind === 'center' ? unnamedCenter() : unnamedSite());

  const about = reported
    ? t('admin.waiting.kicker.reportReview')
    : state === 'held'
      ? t(loaded.heldBy === 'again' ? 'admin.review.kicker.again' : 'admin.review.kicker.word')
      : state === 'hidden'
        ? t('admin.review.kicker.hidden')
        : heldUpdate
          ? t('admin.review.kicker.update')
          : t('admin.review.kicker.plain');
  const waited = ageText(loaded.since);
  const head = [
    ...reports.map((report) =>
      [
        t('admin.review.reportedBy', { who: diverWord(report.username, report.email) ?? t('review.aDiver'), reason: reasonOf(report.reason) }),
        agoText(report.createdAt),
      ]
        .filter((part) => part !== null)
        .join(METADATA_SEPARATOR),
    ),
    ...(state === 'held' ? [[t('admin.review.nobodyElse'), ...(waited === null ? [] : [waited])].join(METADATA_SEPARATOR)] : []),
    ...(loaded.writer === null
      ? []
      : [
          [
            t('admin.review.by', { who }),
            [
              t('admin.review.written', { count: loaded.writer.reviews }),
              ...(loaded.writer.hidden > 0 ? [t('admin.review.hiddenBefore', { count: loaded.writer.hidden })] : []),
            ].join(', '),
          ].join(METADATA_SEPARATOR),
        ]),
  ];

  /** What the admin reads under a hidden or a held text; nothing under a public one. */
  const standing = (at: ReviewUpdate['standing']): string | null =>
    at === null || at.state === 'public'
      ? null
      : at.state === 'held'
        ? t('admin.review.heldUpdate')
        : t('admin.review.hiddenFor', { reason: at.hiddenReason ?? '' });

  const underUpdate = (update: ReviewUpdate) => {
    const { id, words } = update;
    if (id === null || state === 'hidden') return null;
    const at = update.standing?.state ?? 'public';
    const said = standing(update.standing);
    return (
      <View style={styles.adminUpdateActs}>
        {said !== null && <Text style={styles.adminHeadLine}>{said}</Text>}
        {at !== 'public' && (
          <ActionButton
            kind="secondary"
            label={t(at === 'held' ? 'admin.review.showIt' : 'admin.review.showAgain')}
            onPress={() => void decide(`show:${id}`, t(readable && state === 'public' ? 'admin.review.done.shownUpdate' : 'admin.review.done.shownOnly'), 'show', (client) => showReview(client, item.id, words, id))}
            busy={act.busy}
            running={act.running === `show:${id}`}
            accessibilityLabel={t('admin.review.showUpdate')}
          />
        )}
        {at !== 'hidden' && (
          <ActionButton kind="secondary" label={t('admin.review.hideUpdate')} onPress={() => askToHide({ words, update: id })} busy={act.busy} running={false} />
        )}
      </View>
    );
  };

  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {line !== null && hiding === null && asked === null && <AdminLine text={line} />}
        {query.refusal !== null && <AdminLine text={t('admin.review.notRead')} onRetry={query.reload} />}
        {suspended && <AdminLine text={t('admin.review.writerSuspended', { date: shortDate(loaded.writer?.suspendedAt ?? null) })} />}
        {place.status !== 'active' && <AdminLine text={t('admin.review.placeNotPublic')} />}
        <PaneHead kicker={about} title={name} lines={head} />
        {state === 'hidden' && <Text style={styles.adminHeadLine}>{t('admin.review.hiddenFor', { reason: review.standing?.hiddenReason ?? '' })}</Text>}
        <View style={styles.adminReviewCard}>
          <ReviewCard review={review} scheme={scheme} units="metric" underUpdate={underUpdate} />
        </View>
        {reports.map((report) => (
          <View key={report.id} style={{ gap: 4 }}>
            <ClusterLabel
              text={
                reports.length === 1
                  ? t('admin.review.reportNote')
                  : t('admin.review.reportNoteBy', { who: diverWord(report.username, report.email) ?? t('review.aDiver') })
              }
            />
            <Text style={report.note === null ? styles.adminHeadLine : styles.adminFieldValue}>{report.note ?? t('admin.report.none')}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.adminActionBar}>
        {state !== 'public' && (
          <ActionButton
            kind="primary"
            label={t(state === 'held' ? 'admin.review.showIt' : 'admin.review.showAgain')}
            onPress={() => void decide('show', t(readable ? 'admin.review.done.shown' : 'admin.review.done.shownOnly'), 'show', (client) => showReview(client, item.id, review.words))}
            busy={act.busy}
            running={act.running === 'show'}
          />
        )}
        {state !== 'hidden' && (
          <ActionButton
            kind={state === 'public' && reported ? 'primary' : 'secondary'}
            label={t('admin.review.hideDots')}
            onPress={() => askToHide({ words: review.words, update: undefined })}
            busy={act.busy}
            running={false}
          />
        )}
        {reported && (
          <ActionButton
            kind="secondary"
            label={t('admin.review.dismiss', { count: reports.length })}
            onPress={() =>
              void decide('dismiss', t('admin.review.done.dismissed', { count: reports.length }), 'dismiss', (client) =>
                dismissReview(client, item.id, reports, review.words),
              )
            }
            busy={act.busy}
            running={act.running === 'dismiss'}
          />
        )}
        {writer !== null && !suspended && (
          <ActionButton kind="secondary" label={t('admin.review.suspendDots')} onPress={() => {
              setLine(null);
              setSuspending(writer);
            }} busy={act.busy} running={false} />
        )}
      </View>
      {hiding !== null && (
        <AdminDialog
          title={t(hiding.update === undefined ? 'admin.review.hide.title' : 'admin.review.hide.titleUpdate')}
          text={[
            t(hiding.update === undefined ? 'admin.review.hide.text' : 'admin.review.hide.textUpdate'),
            ...(reported ? [t('admin.review.hide.closes', { count: reports.length })] : []),
          ].join(' ')}
          confirm={t('admin.review.hide.confirm')}
          unavailable={reason.trim() === ''}
          onConfirm={() =>
            void decide(
              'hide',
              t(hiding.update === undefined ? 'admin.review.done.hidden' : 'admin.review.done.hiddenUpdate', { who }),
              'hide',
              (client) => hideReview(client, item.id, { reason: reason.trim(), words: hiding.words, update: hiding.update, reports }),
            )
          }
          onCancel={() => setHiding(null)}
          busy={act.busy}
        >
          {line !== null && <AdminLine text={line} />}
          <AdminNoteField label={t('admin.review.hide.reason', { who })} max={REASON_MAX} onChange={setReason} />
        </AdminDialog>
      )}
      {asked !== null && (
        <SuspendDialog
          diver={asked}
          who={asked.name ?? who}
          line={line}
          busy={act.busy}
          onSuspend={(note) =>
            void decide('suspend', t('admin.review.done.suspended'), 'suspend', (client) =>
              suspendDiver(client, asked.userId, note.trim() === '' ? null : note.trim()),
            )
          }
          onCancel={() => setSuspending(null)}
        />
      )}
    </View>
  );
}

const whyText = (refusal: AdminRefusal): string => (refusal === 'changed' ? t('admin.review.changedMeanwhile') : refusalText(refusal));
