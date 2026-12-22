import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, useColorScheme } from 'react-native';

import {
  fetchDiver,
  fetchDivers,
  keepName,
  newUsername,
  reinstateDiver,
  removeName,
  setDiverNote,
  setTrust,
  suspendDiver,
  type AdminDiverDetail,
  type Diver,
  type DiverTrust,
  type NameWhich,
  type SuspendResult,
} from '../../cloud/admin';
import type { AdminItemRef } from '../../domain/adminRoute';
import { fullDate, shortDate, type FieldRow } from '../../format/adminFormat';
import { METADATA_SEPARATOR } from '../../format/display';
import { useAdminAct, type AdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminDialog } from './AdminDialog';
import { ActionButton } from '../ActionButton';
import { AdminLine, refusalText } from './AdminLine';
import { AdminWaiting } from './AdminWaiting';
import { DiverContributions } from './DiverContributions';
import { AdminNoteField, ClusterLabel, FieldRows, PaneHead } from './AdminRows';
import { attempt } from './attempt';

/** The most characters a note on a diver takes (the server's limit; `22001` past it). */
export const NOTE_MAX = 1000;

type DiverRef = Extract<AdminItemRef, { kind: 'diver' }>;

interface Loaded {
  diver: AdminDiverDetail;
  /** How many approved places make a diver trusted, from the list's header. */
  threshold: number;
}

/** What the page reads: the diver, and the threshold the *By count* chip measures them against. */
async function load(client: SupabaseClient, userId: string): Promise<Loaded> {
  const [diver, page] = await Promise.all([
    fetchDiver(client, userId),
    fetchDivers(client, { filter: 'all', query: null, limit: 1, offset: 0 }),
  ]);
  return { diver, threshold: page.threshold };
}

/** The record: what the server counts for this diver, as label-and-value rows. */
function recordRows(diver: Diver): FieldRow[] {
  const suggestions = [
    t('admin.divers.suggestionsValue', { total: diver.suggestions }),
    ...(diver.suggestionsApplied > 0 ? [t('admin.divers.suggestionsApplied', { count: diver.suggestionsApplied })] : []),
    ...(diver.suggestionsOpen > 0 ? [t('admin.divers.suggestionsOpen', { count: diver.suggestionsOpen })] : []),
  ].join(METADATA_SEPARATOR);
  return [
    {
      field: 'approved',
      label: t('admin.divers.placesApproved'),
      text:
        diver.published === diver.approved
          ? String(diver.approved)
          : t('admin.divers.placesApprovedPublic', { approved: diver.approved, published: diver.published }),
    },
    { field: 'inReview', label: t('admin.divers.inReviewRow'), text: String(diver.inReview) },
    { field: 'notAdded', label: t('admin.divers.notAddedRow'), text: String(diver.notAdded) },
    { field: 'suggestions', label: t('admin.divers.suggestionsRow'), text: suggestions },
    { field: 'reports', label: t('admin.divers.reportsRow'), text: String(diver.reports) },
  ];
}

const norm = (text: string): string | null => (text.trim() === '' ? null : text.trim());

type NoteState = 'idle' | 'saved' | 'failed';

/**
 * **The admin's own note on a diver**, saved when the field is left and only when it changed. It keeps
 * its text in its own state (a keystroke never waits on the pane), and a save the server turned away
 * says so and leaves the text where it is, to be saved again on the next leave.
 */
function DiverNote({
  initial,
  save,
  state,
}: {
  initial: string | null;
  save(act: AdminAct, note: string | null): Promise<boolean>;
  state: NoteState;
}) {
  useT();
  // Its own act: on the web a click on *Never* or *Suspend…* blurs this field on mousedown, and the save
  // that starts there must not make the pane's own act refuse the click that follows.
  const act = useAdminAct();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const [text, setText] = useState(initial ?? '');
  const saved = useRef<string | null>(initial === null ? null : norm(initial));
  const label = t('admin.divers.yourNote');
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.adminNoteLabel}>{label}</Text>
      <TextInput
        style={styles.adminNoteInput}
        value={text}
        onChangeText={(next) => setText(next.slice(0, NOTE_MAX))}
        onBlur={() => {
          const next = norm(text);
          if (next === saved.current) return;
          void save(act, next).then((ok) => {
            if (ok) saved.current = next;
          });
        }}
        multiline
        maxLength={NOTE_MAX}
        accessibilityLabel={label}
      />
      <Text style={styles.adminNoteCount}>{t('admin.dialog.count', { count: text.length, max: NOTE_MAX })}</Text>
      {state === 'saved' && <Text style={styles.adminNoteLabel}>{t('admin.divers.noteSaved')}</Text>}
      {state === 'failed' && <Text style={styles.adminNoteLabel}>{t('admin.divers.noteNotSaved')}</Text>}
    </View>
  );
}

/** The sentence a suspension's dialog says: what it does with this diver's own counts. */
function suspendText(diver: Diver): string {
  return [
    t('admin.divers.suspendKeep'),
    ...(diver.inReview > 0 ? [t('admin.divers.suspendReview', { count: diver.inReview })] : []),
    ...(diver.suggestionsOpen > 0 ? [t('admin.divers.suspendOpen', { count: diver.suggestionsOpen })] : []),
    t('admin.divers.suspendReports'),
    t('admin.divers.suspendPublic'),
  ].join(' ');
}

/** What a suspension did, in the server's counts (*1 place became Not added, …*). */
function resultText(date: string, result: SuspendResult): string {
  return t('admin.divers.suspendedResult', {
    date,
    places: t('admin.divers.resultPlaces', { count: result.places }),
    suggestions: t('admin.divers.resultSuggestions', { count: result.suggestions }),
    reports: t('admin.divers.resultReports', { count: result.reports }),
  });
}

/**
 * **One diver's page** (#56), opened from *Divers* (`diver:<id>`): who they are (the address they sign
 * in with — the admin's alone), what the server counts for them, how far they are trusted (*By count ·
 * n of m* / *Always* / *Never*), the admin's own note, and *Suspend…* — which says what it will do before
 * it does it — or, for a suspended diver, a line and *Reinstate*.
 *
 * An act the server turns away is worded from what the diver is now (a suspension that was beaten to it
 * says so, and the page shows the diver as they are); an account that is gone shows no acts. Every act
 * that went through tells the list (`ctx.changed()`).
 */
export function DiverPage({ item, ctx }: { item: DiverRef; ctx: AdminSlotContext }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const act = useAdminAct();
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  const query = useAdminQuery<Loaded>((client) => load(client, item.id), [item.id]);
  const [line, setLine] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [suspending, setSuspending] = useState(false);
  const [suspendNote, setSuspendNote] = useState('');
  const [result, setResult] = useState<SuspendResult | null>(null);
  const [noteState, setNoteState] = useState<NoteState>('idle');
  /** Which question about their words is open (#147), and the words it was opened on, which the act is for. */
  const [asking, setAsking] = useState<{ act: 'removeName' | 'newUsername'; words: string } | null>(null);

  useEffect(() => {
    if (query.refusal === 'gone') ctxRef.current.changed();
  }, [query.refusal]);

  // Back from a place or suggestion this page opened: what it read before may be out of date.
  const seenReturned = useRef(ctx.returned);
  const { reload } = query;
  useEffect(() => {
    if (seenReturned.current === ctx.returned) return;
    seenReturned.current = ctx.returned;
    reload();
  }, [ctx.returned, reload]);

  const leave = () => {
    setLine(refusalText('gone'));
    setLeft(true);
    setSuspending(false);
    ctxRef.current.changed();
  };

  /** The act went through: say so, look at the diver again, and tell the list. */
  const done = (text: string | null) => {
    setLine(text);
    setSuspending(false);
    query.reload();
    ctxRef.current.changed();
  };

  /** An act the server turned away: the diver is looked at again, and the line says what they are now. */
  const turnedAway = (refusal: Parameters<typeof refusalText>[0], changedText: string) => {
    if (refusal === 'gone') return leave();
    setLine(refusal === 'changed' ? changedText : refusalText(refusal));
    setSuspending(false);
    if (refusal === 'changed') {
      query.reload();
      ctxRef.current.changed();
    }
  };

  async function chooseTrust(trust: DiverTrust | null) {
    setLine(null);
    const outcome = await attempt(act, (client) => setTrust(client, item.id, trust), 'trust');
    if (outcome.kind === 'done') done(t('admin.divers.trustSaved'));
    else if (outcome.kind === 'refused') turnedAway(outcome.refusal, refusalText('changed'));
  }

  async function saveNote(noteAct: AdminAct, note: string | null): Promise<boolean> {
    const outcome = await attempt(noteAct, (client) => setDiverNote(client, item.id, note), 'note');
    if (outcome.kind === 'done') {
      setNoteState('saved');
      return true;
    }
    if (outcome.kind === 'refused') {
      if (outcome.refusal === 'gone') leave();
      else setNoteState('failed');
    }
    return false;
  }

  async function suspend() {
    setLine(null);
    const outcome = await attempt(act, (client) => suspendDiver(client, item.id, norm(suspendNote)), 'suspend');
    if (outcome.kind === 'done') {
      setResult(outcome.value ?? null);
      done(null);
    } else if (outcome.kind === 'refused') turnedAway(outcome.refusal, t('admin.divers.alreadySuspended'));
  }

  /** #147: the words the admin sees stay, and the item leaves *Waiting*; words saved since are a change. */
  async function keep(which: NameWhich, words: string) {
    setLine(null);
    const outcome = await attempt(act, (client) => keepName(client, item.id, which, words), which === 'name' ? 'keepName' : 'keepUsername');
    if (outcome.kind === 'done') done(t('admin.names.kept'));
    else if (outcome.kind === 'refused') turnedAway(outcome.refusal, refusalText('changed'));
  }

  async function dropName(words: string) {
    setLine(null);
    setAsking(null);
    const outcome = await attempt(act, (client) => removeName(client, item.id, words), 'removeName');
    if (outcome.kind === 'done') done(t('admin.names.removed'));
    else if (outcome.kind === 'refused') turnedAway(outcome.refusal, refusalText('changed'));
  }

  async function replaceUsername(words: string) {
    setLine(null);
    setAsking(null);
    const outcome = await attempt(act, (client) => newUsername(client, item.id, words), 'newUsername');
    if (outcome.kind === 'done') done(t('admin.names.replaced', { username: `@${outcome.value ?? ''}` }));
    else if (outcome.kind === 'refused') turnedAway(outcome.refusal, refusalText('changed'));
  }

  async function reinstate() {
    setLine(null);
    const outcome = await attempt(act, (client) => reinstateDiver(client, item.id), 'reinstate');
    if (outcome.kind === 'done') {
      setResult(null);
      done(t('admin.divers.reinstated'));
    } else if (outcome.kind === 'refused') turnedAway(outcome.refusal, t('admin.divers.notSuspended'));
  }

  if (query.data === null) {
    if (query.state !== 'failed' || query.refusal === null) return <AdminWaiting text={t('admin.divers.loading')} />;
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine text={refusalText(query.refusal)} onRetry={query.refusal === 'unreachable' ? query.reload : undefined} />
      </View>
    );
  }

  const { diver, threshold } = query.data;
  const gone = left || query.refusal === 'gone';
  const suspended = diver.suspendedAt !== null;
  const address = diver.email ?? t('admin.divers.noAddress');
  // Who they are to others (#147): the name, else the username; the address under them, on this page alone.
  const handle = diver.username === null ? null : `@${diver.username}`;
  const who = diver.name ?? handle ?? address;
  // Which of the two holds a word from the list and waits for the admin, each on its own.
  const heldName = diver.nameFlaggedAt !== null && diver.name !== null;
  const heldUsername = diver.usernameFlaggedAt !== null && diver.username !== null;
  const since = fullDate(diver.createdAt);
  const date = shortDate(diver.suspendedAt);
  const trustChips: { trust: DiverTrust | null; label: string }[] = [
    { trust: null, label: diver.trust === null ? t('admin.divers.byCount', { approved: diver.approved, threshold }) : t('admin.divers.byCountPlain') },
    { trust: 'always', label: t('admin.divers.always') },
    { trust: 'never', label: t('admin.divers.never') },
  ];

  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {heldName && !gone && <AdminLine text={t('admin.names.heldName')} />}
        {heldUsername && !gone && <AdminLine text={t('admin.names.heldUsername')} />}
        {line !== null && <AdminLine text={line} />}
        {suspended && !gone && (
          <AdminLine text={result === null ? t('admin.divers.suspendedOn', { date }) : resultText(date, result)} />
        )}
        <PaneHead
          kicker={suspended ? t('admin.divers.kickerSuspended') : t('admin.divers.kicker')}
          title={who}
          lines={[
            ...(diver.name !== null && handle !== null ? [handle] : []),
            ...(who !== address ? [address] : []),
            ...(since === '' ? [] : [t('admin.divers.since', { date: since })]),
          ]}
          pills={[...(suspended ? [t('admin.divers.suspended')] : []), ...(heldName || heldUsername ? [t('admin.pill.listed')] : [])]}
        />
        <ClusterLabel text={t('admin.divers.contributions')} />
        <FieldRows rows={recordRows(diver)} />
        <DiverContributions diver={diver} ctx={ctx} busy={act.busy} />
        <ClusterLabel text={t('admin.divers.trust')} />
        <View style={[styles.adminChips, { paddingTop: 0 }]} accessibilityRole="toolbar" accessibilityLabel={t('admin.divers.trust')}>
          {trustChips.map(({ trust, label }) => {
            const on = diver.trust === trust;
            return (
              <Pressable
                key={trust ?? 'count'}
                style={pressedStyle(styles, 'pill', [styles.adminChip, on && styles.adminChipSelected])}
                onPress={() => {
                  if (!on) void chooseTrust(trust);
                }}
                disabled={act.busy || gone}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: on, disabled: act.busy || gone }}
              >
                <Text style={[styles.adminChipLabel, on && styles.adminChipLabelSelected]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.adminHeadLine}>{t('admin.divers.trustLine', { threshold })}</Text>
        <DiverNote key={`${diver.userId}:${diver.note ?? ''}`} initial={diver.note} save={saveNote} state={noteState} />
      </ScrollView>
      {!gone && (
        <View style={styles.adminActionBar}>
          {/* #147: with nothing waiting, *Remove name…* and *New username…*, for what the list misses. While
              one of the two waits the bar is about that one, *Keep* and its replacement, and the other's
              button is back once it is settled (the owner's pick B); with both waiting, both are here. */}
          {heldName && diver.name !== null && (
            <ActionButton
              kind="primary"
              label={t('admin.names.keepName')}
              onPress={() => void keep('name', diver.name as string)}
              busy={act.busy}
              running={act.running === 'keepName'}
            />
          )}
          {heldUsername && diver.username !== null && (
            <ActionButton
              kind={heldName ? 'secondary' : 'primary'}
              label={t('admin.names.keepUsername')}
              onPress={() => void keep('username', diver.username as string)}
              busy={act.busy}
              running={act.running === 'keepUsername'}
            />
          )}
          {diver.name !== null && (heldName || !heldUsername) && (
            <ActionButton
              kind="secondary"
              label={t('admin.names.removeNameDots')}
              onPress={() => setAsking({ act: 'removeName', words: diver.name as string })}
              busy={act.busy}
              running={act.running === 'removeName'}
            />
          )}
          {diver.username !== null && (heldUsername || !heldName) && (
            <ActionButton
              kind="secondary"
              label={t('admin.names.newUsernameDots')}
              onPress={() => setAsking({ act: 'newUsername', words: diver.username as string })}
              busy={act.busy}
              running={act.running === 'newUsername'}
            />
          )}
          {suspended ? (
            <>
              <ActionButton
                kind="secondary"
                label={t('admin.divers.reinstate')}
                onPress={() => void reinstate()}
                busy={act.busy}
                running={act.running === 'reinstate'}
              />
              <Text style={styles.adminHeadLine}>{t('admin.divers.reinstateLine')}</Text>
            </>
          ) : (
            <ActionButton
              kind="secondary"
              label={t('admin.divers.suspendDots')}
              onPress={() => {
                setSuspendNote('');
                setSuspending(true);
              }}
              busy={act.busy}
              running={false}
            />
          )}
        </View>
      )}
      {asking?.act === 'removeName' && !gone && (
        <AdminDialog
          title={t('admin.names.removeTitle', { name: asking.words })}
          text={t('admin.names.removeText')}
          confirm={t('admin.names.remove')}
          onConfirm={() => void dropName(asking.words)}
          onCancel={() => setAsking(null)}
          busy={act.busy}
        />
      )}
      {asking?.act === 'newUsername' && !gone && (
        <AdminDialog
          title={t('admin.names.newTitle', { username: `@${asking.words}` })}
          text={t('admin.names.newText')}
          confirm={t('admin.names.newConfirm')}
          onConfirm={() => void replaceUsername(asking.words)}
          onCancel={() => setAsking(null)}
          busy={act.busy}
        />
      )}
      {suspending && !gone && !suspended && (
        <AdminDialog
          title={t('admin.divers.suspendTitle', { who })}
          text={suspendText(diver)}
          confirm={t('admin.divers.suspend')}
          onConfirm={() => void suspend()}
          onCancel={() => setSuspending(false)}
          busy={act.busy}
        >
          <AdminNoteField label={t('admin.divers.suspendNote')} max={NOTE_MAX} onChange={setSuspendNote} />
        </AdminDialog>
      )}
    </View>
  );
}
