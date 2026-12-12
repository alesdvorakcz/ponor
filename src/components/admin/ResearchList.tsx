import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import { fetchResearchNotes, type ResearchNote, type ResearchNoteKind, type ResearchPage } from '../../cloud/admin';
import type { AdminItemRef } from '../../domain/adminRoute';
import { countryName, METADATA_SEPARATOR, unnamedSite } from '../../format/display';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminLine, refusalText } from './AdminLine';
import { AdminWaiting } from './AdminWaiting';

/** How many notes one page of the list asks for; *Show more* asks for the next so many. */
export const RESEARCH_PAGE = 50;

const KINDS: readonly { kind: ResearchNoteKind; chip: 'chipNames' | 'chipPositions' | 'chipConflicts' | 'chipUnconfirmed' }[] = [
  { kind: 'name', chip: 'chipNames' },
  { kind: 'position', chip: 'chipPositions' },
  { kind: 'conflict', chip: 'chipConflicts' },
  { kind: 'unconfirmed', chip: 'chipUnconfirmed' },
];

const chipWord = (kind: ResearchNoteKind): string => t(`admin.research.${KINDS.find((entry) => entry.kind === kind)?.chip ?? 'chipNames'}`);

/** What the list asks the server for: a window of notes, added to the rows or replacing them. */
interface Request {
  offset: number;
  limit: number;
  append: boolean;
}

/** The most notes the server gives in one call (it clamps `p_limit` to this). */
const SERVER_MAX = 200;

/** What one read of the list answered, and the narrowing it was asked under. */
interface Answer {
  page: ResearchPage;
  kind: ResearchNoteKind | null;
  country: string | null;
}

/** A window of notes in consecutive calls of at most what the server gives, folded into one page. */
async function fetchWindow(
  client: SupabaseClient,
  args: { kind: ResearchNoteKind | null; country: string | null; limit: number; offset: number },
): Promise<Answer> {
  let asked = Math.min(args.limit, SERVER_MAX);
  let page = await fetchResearchNotes(client, { ...args, limit: asked });
  const items = [...page.items];
  // A full page means there may be more; a short one is the end of the list.
  while (items.length < args.limit && page.items.length === asked) {
    asked = Math.min(args.limit - items.length, SERVER_MAX);
    const next = await fetchResearchNotes(client, { ...args, offset: args.offset + items.length, limit: asked });
    if (next.items.length === 0) break;
    items.push(...next.items);
    page = next;
  }
  return { page: { ...page, items }, kind: args.kind, country: args.country };
}

const FIRST: Request = { offset: 0, limit: RESEARCH_PAGE, append: false };

interface Shown {
  /** The answer these rows were last made from, so one answer is merged once. */
  from: ResearchPage | null;
  rows: ResearchNote[];
  /** The latest answer's counts (chips, countries, total), kept while the next loads. */
  meta: ResearchPage | null;
}

const selectedNote = (item: AdminItemRef | null, id: string): boolean => item !== null && item.kind === 'note' && item.id === id;

/**
 * **The *Research* list as the board draws it** (#56): research's open notes on public sites under
 * four chips (*Names · Positions · Conflicts · Unconfirmed*, each with its count), a country picker, and
 * rows of *kind · country*, the site's name and the start of the note. Long lists are paged: *Show more*
 * adds the next page under the rows it has, and an act in the pane (`ctx.version`) asks again for as
 * many rows as are loaded, so the closed note leaves and the rest stays where it was.
 */
export function ResearchListView({ ctx }: { ctx: AdminSlotContext }) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const [kind, setKind] = useState<ResearchNoteKind | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [request, setRequest] = useState<Request>(FIRST);
  const [shown, setShown] = useState<Shown>({ from: null, rows: [], meta: null });
  const [seenVersion, setSeenVersion] = useState(ctx.version);
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });

  // A pane acted: ask again for every row loaded so far (set while rendering, so one fetch answers both).
  if (ctx.version !== seenVersion) {
    setSeenVersion(ctx.version);
    setRequest({ offset: 0, limit: Math.max(RESEARCH_PAGE, shown.rows.length), append: false });
  }

  const query = useAdminQuery(
    (client) => fetchWindow(client, { kind, country, limit: request.limit, offset: request.offset }),
    [kind, country, request.offset, request.limit, ctx.version],
  );

  // Fold a new answer into the rows: after the ones already there, or instead of them.
  if (query.data !== null && query.data.page !== shown.from) {
    const { page } = query.data;
    const have = new Set(shown.rows.map((row) => row.id));
    const rows = request.append ? [...shown.rows, ...page.items.filter((row) => !have.has(row.id))] : page.items;
    setShown({ from: page, rows, meta: page });
  }

  useEffect(() => {
    // Only an answer asked under today's narrowing says how many are open (the old one outlives a cleared chip by a render).
    const answer = query.data;
    if (answer !== null && answer.kind === null && answer.country === null && kind === null && country === null) {
      ctxRef.current.setCount('research', answer.page.total);
    }
  }, [query.data, kind, country]);

  const narrow = (nextKind: ResearchNoteKind | null, nextCountry: string | null) => {
    setKind(nextKind);
    setCountry(nextCountry);
    setPicking(false);
    setRequest(FIRST);
    setShown((before) => ({ ...before, rows: [] }));
  };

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
  const countries = meta.byCountry;
  const allCount = countries.reduce((sum, entry) => sum + entry.n, 0);
  const countryLabel = country === null ? t('admin.research.allCountries') : (countryName(country) ?? country);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.adminListHead}>
        <Text style={styles.adminListTitle} accessibilityRole="header">
          {t('admin.research.title')}
        </Text>
        <Text style={styles.adminListSub}>
          {meta.total === 0 ? t('admin.research.nothing') : t('admin.research.subtitle', { count: meta.total })}
        </Text>
        <View style={styles.adminChips} accessibilityRole="toolbar" accessibilityLabel={t('admin.research.filter')}>
          {KINDS.map(({ kind: key, chip }) => {
            const on = kind === key;
            const label = t(`admin.research.${chip}`);
            return (
              <Pressable
                key={key}
                style={pressedStyle(styles, 'pill', [styles.adminChip, on && styles.adminChipSelected])}
                onPress={() => narrow(on ? null : key, country)}
                accessibilityRole="button"
                accessibilityLabel={t('admin.research.chipSpoken', { label, count: meta.byKind[key] })}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.adminChipLabel, on && styles.adminChipLabelSelected]}>{label}</Text>
                <Text style={[styles.adminChipCount, on && styles.adminChipCountSelected]}>{meta.byKind[key]}</Text>
              </Pressable>
            );
          })}
          <Pressable
            style={pressedStyle(styles, 'pill', [styles.adminChip, country !== null && styles.adminChipSelected])}
            onPress={() => setPicking((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel={countryLabel}
            accessibilityState={{ expanded: picking, selected: country !== null }}
          >
            <Text style={[styles.adminChipLabel, country !== null && styles.adminChipLabelSelected]}>{countryLabel}</Text>
            <Text style={[styles.adminChipCount, country !== null && styles.adminChipCountSelected]}>{picking ? '▴' : '▾'}</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView style={{ flex: 1 }}>
        {picking && (
          <View>
            {[{ code: null, n: allCount }, ...countries.map((entry) => ({ code: entry.country, n: entry.n }))].map(({ code, n }) => {
              const name = code === null ? t('admin.research.allCountries') : (countryName(code) ?? code);
              const on = code === country;
              return (
                <Pressable
                  key={code ?? 'all'}
                  style={pressedStyle(styles, 'row', [styles.adminRow, on && styles.adminRowSelected])}
                  onPress={() => narrow(kind, code)}
                  accessibilityRole="button"
                  accessibilityLabel={t('admin.research.countrySpoken', { name, count: n })}
                  accessibilityState={{ selected: on }}
                >
                  <Text style={styles.adminRowName}>{name}</Text>
                  <Text style={styles.adminRowSub}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {rows.length === 0 && !loading && query.state !== 'failed' ? (
          <View style={styles.adminListHead}>
            <Text style={styles.adminRowName}>{t('admin.research.empty')}</Text>
            <Text style={styles.adminRowSub}>{t('admin.research.emptyText')}</Text>
          </View>
        ) : (
          rows.map((row) => {
            const on = selectedNote(ctx.item, row.id);
            const place = row.country === null ? null : (countryName(row.country) ?? row.country);
            const kicker = place === null ? chipWord(row.kind) : [chipWord(row.kind), place].join(METADATA_SEPARATOR);
            const name = row.name ?? unnamedSite();
            const snippet = row.note === null ? '' : row.note.trim();
            return (
              <Pressable
                key={row.id}
                style={pressedStyle(styles, 'row', [styles.adminRow, on && styles.adminRowSelected])}
                onPress={() => ctx.open({ kind: 'note', id: row.id, siteId: row.siteId })}
                accessibilityRole="button"
                accessibilityLabel={t('admin.research.rowSpoken', { kicker, name })}
                accessibilityState={{ selected: on }}
              >
                <Text style={styles.adminRowKicker}>{kicker}</Text>
                <Text style={styles.adminRowName}>{name}</Text>
                {snippet !== '' && (
                  <Text style={styles.adminRowSub} numberOfLines={2}>
                    {snippet}
                  </Text>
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
            <Pressable
              style={pressedStyle(styles, 'pill', styles.secondaryAction)}
              onPress={() => setRequest({ offset: rows.length, limit: RESEARCH_PAGE, append: true })}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel={t('admin.research.showMore')}
              accessibilityState={{ disabled: loading }}
            >
              <Text style={styles.secondaryActionLabel}>{t('admin.research.showMore')}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
