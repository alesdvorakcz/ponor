import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, useColorScheme } from 'react-native';

import { fetchDivers, setTrustedAfter, type Diver, type DiverPage } from '../../cloud/admin';
import type { AdminItemRef } from '../../domain/adminRoute';
import { METADATA_SEPARATOR } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { useStyles } from '../../theme/useStyles';
import { AdminLine, refusalText } from './AdminLine';
import { ActionButton } from '../ActionButton';
import { AdminWaiting } from './AdminWaiting';
import { AdminPill } from './AdminRows';
import { attempt } from './attempt';

/** How many divers one page of the list asks for; *Show more* asks for the next so many. */
export const DIVERS_PAGE = 50;

/** The trust threshold's range: the server takes 1 to 100. */
export const THRESHOLD_MIN = 1;
export const THRESHOLD_MAX = 100;

/** The most divers the server gives in one call (it clamps `p_limit` to this). */
const SERVER_MAX = 500;

export type DiverFilter = 'all' | 'contributed' | 'trusted' | 'suspended';

const FILTERS: readonly { filter: DiverFilter; chip: 'chipAll' | 'chipContributed' | 'chipTrusted' | 'chipSuspended' }[] = [
  { filter: 'all', chip: 'chipAll' },
  { filter: 'contributed', chip: 'chipContributed' },
  { filter: 'trusted', chip: 'chipTrusted' },
  { filter: 'suspended', chip: 'chipSuspended' },
];

/** What the list asks the server for: a window of divers, added to the rows or replacing them. */
interface Request {
  offset: number;
  limit: number;
  append: boolean;
}

/** What one read answered, and the filter and search it was asked under. */
interface Answer {
  page: DiverPage;
  filter: DiverFilter;
  query: string | null;
}

/** A window of divers in consecutive calls of at most what the server gives, folded into one page. */
async function fetchWindow(
  client: SupabaseClient,
  args: { filter: DiverFilter; query: string | null; limit: number; offset: number },
): Promise<Answer> {
  let asked = Math.min(args.limit, SERVER_MAX);
  let page = await fetchDivers(client, { ...args, limit: asked });
  const items = [...page.items];
  // A full page means there may be more; a short one is the end of the list.
  while (items.length < args.limit && page.items.length === asked) {
    asked = Math.min(args.limit - items.length, SERVER_MAX);
    const next = await fetchDivers(client, { ...args, offset: args.offset + items.length, limit: asked });
    if (next.items.length === 0) break;
    items.push(...next.items);
    page = next;
  }
  return { page: { ...page, items }, filter: args.filter, query: args.query };
}

/** How long the typing pauses before the search is asked (the Places list's). */
const DEBOUNCE_MS = 250;

const FIRST: Request = { offset: 0, limit: DIVERS_PAGE, append: false };

interface Shown {
  /** The answer these rows were last made from, so one answer is merged once. */
  from: DiverPage | null;
  rows: Diver[];
  /** The latest answer's counts (threshold, trusted, suspended), kept while the next loads. */
  meta: DiverPage | null;
  /** How many accounts there are: the total of the last unfiltered answer. */
  accounts: number | null;
}

const selectedDiver = (item: AdminItemRef | null, id: string): boolean => item !== null && item.kind === 'diver' && item.id === id;

/** *2 approved · 1 in review · 4 suggestions · 3 applied · 1 report* — what the server counts, in the row's words. */
export function recordSummary(diver: Diver): string {
  const parts = [
    ...(diver.approved > 0 ? [t('admin.divers.approved', { count: diver.approved })] : []),
    ...(diver.inReview > 0 ? [t('admin.divers.inReview', { count: diver.inReview })] : []),
    ...(diver.notAdded > 0 ? [t('admin.divers.notAdded', { count: diver.notAdded })] : []),
    ...(diver.suggestions > 0 ? [t('admin.divers.suggestions', { count: diver.suggestions })] : []),
    ...(diver.suggestionsApplied > 0 ? [t('admin.divers.applied', { count: diver.suggestionsApplied })] : []),
    ...(diver.reports > 0 ? [t('admin.divers.reports', { count: diver.reports })] : []),
    ...(diver.trust === 'always' ? [t('admin.divers.always')] : diver.trust === 'never' ? [t('admin.divers.never')] : []),
  ];
  return parts.length === 0 ? t('admin.divers.none') : parts.join(METADATA_SEPARATOR);
}

/** The mark a row carries: suspended outranks trusted. */
export function diverMark(diver: Diver): string | null {
  if (diver.suspendedAt !== null) return t('admin.divers.suspended');
  return diver.trusted ? t('admin.divers.trusted') : null;
}

/**
 * **The *Divers* list as the board draws it** (#56): every account by the address it signs in with
 * (the admin's to see, the server's call), the trust threshold's stepper in the header, four filter
 * chips (*All · Contributed · Trusted · Suspended*) and rows of address, record and a mark. Paged like
 * *Research*: *Show more* adds the next page under the rows it has, and an act in the pane
 * (`ctx.version`) or the stepper asks again for as many rows as are loaded, keeping the rows on screen
 * until the answer comes.
 */
export function DiversListView({ ctx }: { ctx: AdminSlotContext }) {
  useT();
  const styles = useStyles(resolveScheme(useColorScheme()));
  const act = useAdminAct();
  const [filter, setFilter] = useState<DiverFilter>('all');
  const [text, setText] = useState('');
  const [typed, setTyped] = useState('');
  const typedRef = useRef('');
  const [request, setRequest] = useState<Request>(FIRST);
  const [shown, setShown] = useState<Shown>({ from: null, rows: [], meta: null, accounts: null });
  const [seenVersion, setSeenVersion] = useState(ctx.version);
  const [round, setRound] = useState(0);
  const [line, setLine] = useState<string | null>(null);
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  // A pane acted: ask again for every row loaded so far (set while rendering, so one fetch answers both).
  if (ctx.version !== seenVersion) {
    setSeenVersion(ctx.version);
    setRequest({ offset: 0, limit: Math.max(DIVERS_PAGE, shown.rows.length), append: false });
  }

  const query = useAdminQuery(
    (client) => fetchWindow(client, { filter, query: typed === '' ? null : typed, limit: request.limit, offset: request.offset }),
    [filter, typed, request.offset, request.limit, ctx.version, round],
  );

  // Fold a new answer into the rows: after the ones already there, or instead of them.
  if (query.data !== null && query.data.page !== shown.from) {
    const { page } = query.data;
    const have = new Set(shown.rows.map((row) => row.userId));
    const rows = request.append ? [...shown.rows, ...page.items.filter((row) => !have.has(row.userId))] : page.items;
    setShown({ from: page, rows, meta: page, accounts: query.data.filter === 'all' && query.data.query === null ? page.total : shown.accounts });
  }

  const narrow = (next: DiverFilter) => {
    setFilter(next);
    setRequest(FIRST);
    setShown((before) => ({ ...before, rows: [] }));
  };

  // The search is asked once the typing pauses; a new search starts the list over, as a new chip does.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = text.trim();
      if (typedRef.current === next) return;
      typedRef.current = next;
      setTyped(next);
      setRequest(FIRST);
      setShown((before) => ({ ...before, rows: [] }));
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  /** Asks again for every row loaded, under the same filter, and keeps the rows until the answer comes. */
  const refresh = () => {
    setRequest({ offset: 0, limit: Math.max(DIVERS_PAGE, shown.rows.length), append: false });
    setRound((n) => n + 1);
  };

  async function step(to: number) {
    setLine(null);
    const result = await attempt(act, (client) => setTrustedAfter(client, to));
    if (result.kind === 'done') refresh();
    else if (result.kind === 'refused') setLine(refusalText(result.refusal));
  }

  const { rows, meta } = shown;
  if (meta === null) {
    if (query.state !== 'failed' || query.refusal === null) return <AdminWaiting text={t('admin.gate.checking')} top={0.3} />;
    return (
      <View style={styles.adminListHead}>
        <AdminLine text={refusalText(query.refusal)} onRetry={query.refusal === 'unreachable' ? query.reload : undefined} />
      </View>
    );
  }

  const loading = query.state === 'loading';
  const more = rows.length < meta.total && rows.length > 0;
  const subtitle = [
    ...(shown.accounts === null ? [] : [t('admin.divers.accounts', { count: shown.accounts })]),
    t('admin.divers.trustedCount', { count: meta.trusted }),
    t('admin.divers.suspendedCount', { count: meta.suspended }),
  ].join(METADATA_SEPARATOR);
  const threshold = meta.threshold;
  const counts: Partial<Record<DiverFilter, number>> = { trusted: meta.trusted, suspended: meta.suspended };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.adminListHead}>
        <Text style={styles.adminListTitle} accessibilityRole="header">
          {t('admin.divers.title')}
        </Text>
        <Text style={styles.adminListSub}>{subtitle}</Text>
        <View style={styles.adminStepperRow}>
          <Text style={styles.adminStepperText}>{t('admin.divers.thresholdBefore')}</Text>
          <View style={styles.adminStepperBox}>
            <Pressable
              style={pressedStyle(styles, 'row', styles.adminStepperButton)}
              onPress={() => void step(threshold - 1)}
              disabled={act.busy || threshold <= THRESHOLD_MIN}
              accessibilityRole="button"
              accessibilityLabel={t('admin.divers.thresholdLess')}
              accessibilityState={{ disabled: act.busy || threshold <= THRESHOLD_MIN }}
            >
              <Text style={styles.adminStepperGlyph}>−</Text>
            </Pressable>
            <Text style={styles.adminStepperValue} accessibilityLabel={t('admin.divers.thresholdSpoken', { count: threshold })}>
              {threshold}
            </Text>
            <Pressable
              style={pressedStyle(styles, 'row', styles.adminStepperButton)}
              onPress={() => void step(threshold + 1)}
              disabled={act.busy || threshold >= THRESHOLD_MAX}
              accessibilityRole="button"
              accessibilityLabel={t('admin.divers.thresholdMore')}
              accessibilityState={{ disabled: act.busy || threshold >= THRESHOLD_MAX }}
            >
              <Text style={styles.adminStepperGlyph}>+</Text>
            </Pressable>
          </View>
          <Text style={styles.adminStepperText}>{t('admin.divers.thresholdAfter')}</Text>
        </View>
        {line !== null && <AdminLine text={line} />}
        <TextInput
          style={styles.adminSearchInput}
          value={text}
          onChangeText={setText}
          placeholder={t('admin.divers.search')}
          accessibilityLabel={t('admin.divers.search')}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
        />
        <View style={styles.adminChips} accessibilityRole="toolbar" accessibilityLabel={t('admin.divers.filter')}>
          {FILTERS.map(({ filter: key, chip }) => {
            const on = filter === key;
            const label = t(`admin.divers.${chip}`);
            const count = counts[key];
            return (
              <Pressable
                key={key}
                style={pressedStyle(styles, 'pill', [styles.adminChip, on && styles.adminChipSelected])}
                onPress={() => narrow(key)}
                accessibilityRole="button"
                accessibilityLabel={count === undefined ? label : t('admin.divers.chipSpoken', { label, count })}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.adminChipLabel, on && styles.adminChipLabelSelected]}>{label}</Text>
                {count !== undefined && <Text style={[styles.adminChipCount, on && styles.adminChipCountSelected]}>{count}</Text>}
              </Pressable>
            );
          })}
        </View>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
        {rows.length === 0 && loading ? (
          <AdminWaiting text={t('admin.gate.checking')} top={0.3} />
        ) : rows.length === 0 && query.state !== 'failed' ? (
          <View style={styles.adminListHead}>
            <Text style={styles.adminRowName}>{t('admin.divers.empty')}</Text>
            <Text style={styles.adminRowSub}>{t('admin.divers.emptyText')}</Text>
          </View>
        ) : (
          rows.map((row) => {
            const on = selectedDiver(ctx.item, row.userId);
            // Who they are to others (#147): the name with the username under it, or the username alone.
            const handle = row.username === null ? null : `@${row.username}`;
            const name = row.name ?? handle ?? row.email ?? t('admin.divers.noAddress');
            const summary = recordSummary(row);
            const mark = diverMark(row);
            return (
              <Pressable
                key={row.userId}
                style={pressedStyle(styles, 'row', [styles.adminRow, on && styles.adminRowSelected])}
                onPress={() => ctx.open({ kind: 'diver', id: row.userId })}
                accessibilityRole="button"
                accessibilityLabel={[name, ...(mark === null ? [] : [mark]), summary].join(', ')}
                accessibilityState={{ selected: on }}
              >
                <Text style={styles.adminRowName}>{name}</Text>
                {row.name !== null && handle !== null && <Text style={styles.adminRowSub}>{handle}</Text>}
                <Text style={styles.adminRowSub}>{summary}</Text>
                {mark !== null && (
                  <View style={styles.adminRowPills}>
                    <AdminPill text={mark} />
                  </View>
                )}
              </Pressable>
            );
          })
        )}
        {query.state === 'failed' && query.refusal !== null && (
          <View style={styles.adminListHead}>
            <AdminLine text={refusalText(query.refusal)} onRetry={query.refusal === 'unreachable' ? query.reload : undefined} />
          </View>
        )}
        {more && query.state !== 'failed' && (
          <View style={styles.adminListHead}>
            <ActionButton
              kind="secondary"
              label={t('admin.divers.showMore')}
              onPress={() => setRequest({ offset: rows.length, limit: DIVERS_PAGE, append: true })}
              busy={loading}
              running={loading && request.append}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}
