import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import {
  closeResearchNote,
  editPlace,
  fetchPlace,
  hidePlace,
  type AdminPlace,
  type AdminRefusal,
  type PlaceFact,
  type PlaceNote,
} from '../../cloud/admin';
import type { MapPoint } from '../../domain/mapSites';
import { fieldRows, placeName, shortDate } from '../../format/adminFormat';
import { formatCoordinates, formatPlaceTokens, METADATA_SEPARATOR, unnamedSite } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT, type TranslationKey } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { DepthValue } from '../DepthValue';
import { AdminDialog } from './AdminDialog';
import { AdminLine, refusalText } from './AdminLine';
import { AdminMap, neighbourMarks } from './AdminMap';
import { ClusterLabel, FieldRows, PaneHead } from './AdminRows';
import { attempt } from './attempt';
import { PlaceEditor, suggestibleOf } from './PlaceEditor';
import { PlacingPane } from './PlacingPane';

/** What the pane needs of the address: the note and the site it is about. */
export interface NoteRef {
  kind: 'note';
  id: string;
  siteId: string;
}

type Act = 'close' | 'edit' | 'move' | 'hide';
type Why = 'closed' | 'hidden' | 'merged' | 'changed';
type KindKey = 'position' | 'conflict' | 'name' | 'unconfirmed' | 'other';

const pointOf = (fields: Readonly<Record<string, unknown>>): MapPoint | null => {
  const { latitude, longitude } = fields;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
};

/** An *identity* note on a site research left unclear is what the list calls *Unconfirmed*. */
function kindOf(note: PlaceNote): KindKey {
  if (note.kind === 'identity') return 'unconfirmed';
  return note.kind === 'position' || note.kind === 'conflict' || note.kind === 'name' ? note.kind : 'other';
}

/** The words for a fact's field: the area's own for fields it knows, else the field as research names it. */
const FACT_LABEL: Readonly<Record<string, TranslationKey>> = {
  name: 'admin.field.name',
  alt_name: 'admin.field.alt_names',
  max_depth_m: 'admin.field.max_depth_m',
  site_types: 'admin.field.site_types',
  entry: 'admin.field.entry',
  water_body: 'admin.field.water_body',
  wreck_sunk_year: 'admin.field.wreck_sunk_year',
  min_depth_m: 'admin.research.fact.min_depth_m',
  visibility_min_m: 'admin.research.fact.visibility_min_m',
  visibility_max_m: 'admin.research.fact.visibility_max_m',
  water_temp_min_c: 'admin.research.fact.water_temp_min_c',
  water_temp_max_c: 'admin.research.fact.water_temp_max_c',
  current: 'admin.research.fact.current',
  best_months: 'admin.research.fact.best_months',
  is_dive_site: 'admin.research.fact.is_dive_site',
  notice: 'admin.research.fact.notice',
  history: 'admin.research.fact.history',
  highlight: 'admin.research.fact.highlight',
  hazard: 'admin.research.fact.hazard',
  difficulty_wording: 'admin.research.fact.difficulty_wording',
  region: 'admin.research.fact.region',
  other: 'admin.research.fact.other',
};

const factLabel = (field: string): string => (Object.hasOwn(FACT_LABEL, field) ? t(FACT_LABEL[field] as TranslationKey) : field);

/** A fact's value in words, or a depth for the caller to draw in its band; anything odd as its raw text. */
function factValue(field: string, value: unknown): { text: string } | { depth: number } {
  if ((field === 'max_depth_m' || field === 'min_depth_m') && typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return { depth: value };
  }
  if (value === null || value === undefined) return { text: '—' };
  if (typeof value === 'string') return { text: value };
  if (typeof value === 'number' || typeof value === 'boolean') return { text: String(value) };
  if ((field === 'entry' || field === 'site_types') && Array.isArray(value)) {
    const words = formatPlaceTokens(field === 'site_types' ? 'siteTypes' : field, value);
    if (words !== null) return { text: words };
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const { latitude, longitude } = value as Record<string, unknown>;
    const at = typeof latitude === 'number' && typeof longitude === 'number' ? formatCoordinates(latitude, longitude) : null;
    if (at !== null) return { text: at };
  }
  if (Array.isArray(value) && value.every((entry) => typeof entry === 'string' || typeof entry === 'number')) {
    return { text: value.join(', ') };
  }
  return { text: JSON.stringify(value) ?? '—' };
}

const HOST = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#@]*@)?([^/?#:]+)/iu;
const RAW_MAX = 60;

/** Where a fact came from, as a few words: the page's domain, else the name research gave it, else what it wrote. */
function sourceWords(fact: PlaceFact): string {
  const host = fact.source === null ? null : (HOST.exec(fact.source)?.[1]?.replace(/^www\./iu, '') ?? null);
  if (host !== null) return host;
  if (fact.sourceName !== null && fact.sourceName.trim() !== '') return fact.sourceName.trim();
  if (fact.source !== null && fact.source.trim() !== '') return fact.source.trim().slice(0, RAW_MAX);
  return t('admin.research.noSource');
}

function FactRows({ facts }: { facts: readonly PlaceFact[] }) {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  return (
    <View>
      {facts.map((fact, index) => {
        const value = factValue(fact.field, fact.value);
        const source = [sourceWords(fact), ...(fact.evidenceCheck === 'found' ? [t('admin.research.quoteFound')] : [])].join(METADATA_SEPARATOR);
        return (
          // A fact has no id of its own; the server's order is stable for one read.
           
          <View key={`${fact.field}:${index}`} style={styles.adminFieldRow}>
            <Text style={styles.adminFieldLabel}>{factLabel(fact.field)}</Text>
            <View style={{ flex: 1, gap: 2, alignItems: 'flex-start' }}>
              {'depth' in value ? (
                <DepthValue metres={value.depth} scheme={scheme} units="metric" />
              ) : (
                <Text style={styles.adminFieldValue}>{value.text}</Text>
              )}
              <Text style={styles.adminNearMeta}>{source}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function ActButton({ label, onPress, tone, busy }: { label: string; onPress: () => void; tone: 'primary' | 'secondary' | 'text'; busy: boolean }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <Pressable
      style={pressedStyle(styles, tone === 'text' ? 'dim' : 'pill', tone === 'primary' ? styles.action : tone === 'secondary' ? styles.secondaryAction : styles.adminTextAction)}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy }}
    >
      <Text style={tone === 'primary' ? styles.actionLabel : styles.secondaryActionLabel}>{label}</Text>
    </Pressable>
  );
}

/**
 * **A research note, as the board draws it** (#56): the note, what research found beside it (each fact
 * with the domain of its page and *quote found* when the script found the quote there), the map, the
 * site's other open notes (each with its own *Close*) and research's identity note as context — and what
 * the admin does about it. *Move the pin*, *Edit* and *Hide…* each close this note in the same call
 * (`closeNote`); *Close the note* answers it with nothing changed; an unconfirmed note's first act is
 * *It is real · close the note*. After any of them the note has left the list and the pane says so and
 * shows no acts. One that the server turns away is worded from the site as it is now.
 */
export function ResearchNoteReview({ item, ctx }: { item: NoteRef; ctx: AdminSlotContext }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const act = useAdminAct();
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  const query = useAdminQuery<AdminPlace>((client) => fetchPlace(client, 'site', item.siteId), [item.siteId, item.id]);
  const [line, setLine] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [mode, setMode] = useState<'none' | 'edit' | 'placing' | 'hide'>('none');

  const missing = query.data !== null && !query.data.notes.some((note) => note.id === item.id);
  const reportedGone = useRef(false);
  useEffect(() => {
    if ((query.refusal === 'gone' || missing) && !left && !reportedGone.current) {
      reportedGone.current = true;
      ctxRef.current.changed();
    }
  }, [query.refusal, missing, left]);

  const leave = (text: string) => {
    setLine(text);
    setLeft(true);
    setMode('none');
    ctxRef.current.changed();
  };

  /** Words a refusal; a `changed` one looks at the site again first. */
  async function explain(which: Act, refusal: AdminRefusal) {
    const said = (why: Why) => t(`admin.research.notDone.${which}`, { why: t(`admin.research.why.${why}`) });
    if (refusal === 'gone') return leave(refusalText('gone'));
    if (refusal !== 'changed') {
      setLine(refusalText(refusal));
      if (mode === 'hide') setMode('none');
      return;
    }
    const fresh = await attempt(act, (client) => fetchPlace(client, 'site', item.siteId));
    if (fresh.kind === 'refused' && fresh.refusal === 'gone') return leave(said('closed'));
    if (fresh.kind !== 'done' || fresh.value === undefined) {
      setLine(refusalText(fresh.kind === 'refused' ? fresh.refusal : 'changed'));
      setMode('none');
      return;
    }
    const now = fresh.value;
    if (!now.notes.some((note) => note.id === item.id)) return leave(said('closed'));
    if (now.status === 'hidden' || now.status === 'merged') return leave(said(now.status));
    setLine(said('changed'));
    setMode('none');
    query.reload();
  }

  async function perform(which: Act, call: (client: Parameters<Parameters<typeof attempt>[1]>[0]) => Promise<void>, done: string) {
    setLine(null);
    const result = await attempt(act, call);
    if (result.kind === 'done') return leave(done);
    if (result.kind === 'refused') await explain(which, result.refusal);
  }

  async function closeOther(note: PlaceNote) {
    setLine(null);
    const result = await attempt(act, (client) => closeResearchNote(client, note.id));
    if (result.kind === 'done') {
      setLine(t('admin.research.done.closedOther'));
      query.reload();
      ctxRef.current.changed();
      return;
    }
    if (result.kind === 'refused') {
      setLine(refusalText(result.refusal));
      query.reload();
    }
  }

  if (query.data === null) {
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine
          text={query.state === 'failed' && query.refusal !== null ? refusalText(query.refusal) : t('admin.research.loading')}
          onRetry={query.state === 'failed' && query.refusal === 'unreachable' ? query.reload : undefined}
        />
      </View>
    );
  }

  const place = query.data;
  const note = place.notes.find((entry) => entry.id === item.id);
  if (note === undefined) {
    return (
      <View style={styles.adminPaneBody}>
        <AdminLine text={line ?? refusalText('gone')} />
      </View>
    );
  }

  const kind = kindOf(note);
  const name = placeName(place.fields) ?? unnamedSite();
  const pin = pointOf(place.fields);
  const others = place.notes.filter((entry) => entry.id !== item.id && entry.kind !== 'identity');
  const identity = place.notes.filter((entry) => entry.id !== item.id && entry.kind === 'identity');
  const researched = shortDate(note.researchedAt);
  const status = place.status === 'active' || place.status === 'pending' || place.status === 'hidden' || place.status === 'merged' ? place.status : null;
  const sub = [
    t('admin.research.site'),
    ...(status === null ? [] : [t(`admin.research.status.${status}`)]),
    ...(place.approvedVia === 'import' ? [t('admin.research.fromOsm')] : []),
    ...(researched === '' ? [] : [t('admin.research.researched', { date: researched })]),
  ].join(METADATA_SEPARATOR);
  const header = <PaneHead kicker={t(`admin.research.kicker.${kind}`)} title={name} lines={[sub]} />;
  const canAct = !left;

  if (mode === 'edit' || mode === 'placing') {
    return (
      <View style={styles.adminPane}>
        <ScrollView contentContainerStyle={styles.adminPaneBody}>
          {line !== null && <AdminLine text={line} />}
          {header}
          {mode === 'placing' && pin !== null ? (
            <PlacingPane
              point={pin}
              nearby={neighbourMarks('site', place.nearby)}
              line={t('admin.research.placingLine')}
              onCancel={() => setMode('none')}
              onUse={(point) => void perform('move', (client) => editPlace(client, 'site', place.id, { ...point }, item.id), t('admin.research.done.moved'))}
            />
          ) : (
            <PlaceEditor
              key={place.id}
              kind="site"
              values={suggestibleOf('site', place.fields)}
              nearby={place.nearby}
              busy={act.busy}
              saveLabel={t('admin.research.saveClose')}
              line={t('admin.research.savingCloses')}
              onCancel={() => setMode('none')}
              onSave={(changed) => void perform('edit', (client) => editPlace(client, 'site', place.id, changed, item.id), t('admin.research.done.saved'))}
            />
          )}
        </ScrollView>
      </View>
    );
  }

  const hideText = [
    t('admin.research.hide.leaves'),
    place.dives > 0 ? t('admin.research.hide.dives', { count: place.dives }) : t('admin.research.hide.noDives'),
    t('admin.research.hide.closes'),
  ].join(' ');
  const noteText = note.note !== null && note.note.trim() !== '' ? note.note : null;
  const rows = fieldRows('site', place.fields);

  const closeNote = () =>
    void perform('close', (client) => closeResearchNote(client, item.id), t(kind === 'unconfirmed' ? 'admin.research.done.real' : 'admin.research.done.closed'));

  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {line !== null && <AdminLine text={line} />}
        {header}
        <Text style={noteText === null ? styles.adminHeadLine : styles.adminFieldValue}>{noteText ?? '—'}</Text>
        {identity.length > 0 && (
          <>
            <ClusterLabel text={t('admin.research.identity')} />
            {identity.map((entry) => (
              <Text key={entry.id} style={styles.adminHeadLine}>
                {entry.note ?? '—'}
              </Text>
            ))}
          </>
        )}
        <AdminMap kind="site" pin={pin} nearby={place.nearby} />
        {place.facts.length > 0 && (
          <>
            <ClusterLabel text={t('admin.research.found')} />
            <FactRows facts={place.facts} />
          </>
        )}
        {rows.length > 0 && (
          <>
            <ClusterLabel text={t('admin.place.thePlace')} />
            <FieldRows rows={rows} />
          </>
        )}
        {others.length > 0 && (
          <>
            <ClusterLabel text={t('admin.research.otherNotes')} />
            {others.map((entry) => {
              const word = t(`admin.research.noteKind.${entry.kind === 'name' || entry.kind === 'position' || entry.kind === 'conflict' || entry.kind === 'region' ? entry.kind : 'other'}`);
              return (
                <View key={entry.id} style={styles.adminFieldRow}>
                  <Text style={styles.adminFieldValue}>{entry.note ?? '—'}</Text>
                  {canAct && (
                    <Pressable
                      style={pressedStyle(styles, 'dim', styles.adminTextAction)}
                      onPress={() => void closeOther(entry)}
                      disabled={act.busy}
                      accessibilityRole="button"
                      accessibilityLabel={t('admin.research.closeSpoken', { kind: word })}
                    >
                      <Text style={styles.secondaryActionLabel}>{t('admin.research.close')}</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
      {canAct && (
        <View style={styles.adminActionBar}>
          {kind === 'unconfirmed' ? (
            <>
              <ActButton label={t('admin.research.realClose')} onPress={closeNote} tone="primary" busy={act.busy} />
              <ActButton label={t('admin.research.hideDots')} onPress={() => setMode('hide')} tone="secondary" busy={act.busy} />
              <ActButton label={t('admin.research.edit')} onPress={() => setMode('edit')} tone="secondary" busy={act.busy} />
            </>
          ) : (
            <>
              {kind === 'position' && pin !== null ? (
                <>
                  <ActButton label={t('admin.research.movePin')} onPress={() => setMode('placing')} tone="primary" busy={act.busy} />
                  <ActButton label={t('admin.research.edit')} onPress={() => setMode('edit')} tone="secondary" busy={act.busy} />
                </>
              ) : (
                <ActButton label={t('admin.research.edit')} onPress={() => setMode('edit')} tone="primary" busy={act.busy} />
              )}
              {kind !== 'conflict' && (
                <ActButton label={t('admin.research.hideDots')} onPress={() => setMode('hide')} tone="secondary" busy={act.busy} />
              )}
              <View style={{ flex: 1 }} />
              <ActButton label={t('admin.research.closeNote')} onPress={closeNote} tone="text" busy={act.busy} />
            </>
          )}
        </View>
      )}
      {mode === 'hide' && (
        <AdminDialog
          title={t('admin.research.hide.title', { name })}
          text={hideText}
          confirm={t('admin.research.hide.confirm')}
          onConfirm={() => void perform('hide', (client) => hidePlace(client, 'site', place.id, item.id), t('admin.research.done.hidden'))}
          onCancel={() => setMode('none')}
          busy={act.busy}
        />
      )}
    </View>
  );
}
