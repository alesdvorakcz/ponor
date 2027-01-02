import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import { diverWord, fetchQueue, type QueueItem } from '../../cloud/admin';
import type { AdminItemRef } from '../../domain/adminRoute';
import type { PlaceKind } from '../../domain/placePicker';
import { ageText } from '../../format/adminFormat';
import { METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { useStyles } from '../../theme/useStyles';
import { AdminLine, refusalText } from './AdminLine';
import { AdminWaiting } from './AdminWaiting';
import { AdminPill } from './AdminRows';

export type WaitingFilter = 'all' | 'places' | 'suggestions' | 'reports' | 'reviews' | 'names';

const FILTER_OF: Record<QueueItem['item'], Exclude<WaitingFilter, 'all'>> = {
  place: 'places',
  suggestion: 'suggestions',
  report: 'reports',
  review: 'reviews',
  name: 'names',
};

/** Where a queue row opens: its own pane, or for a name (#147) the diver's page. */
export type QueueRef = { kind: Exclude<QueueItem['item'], 'name'>; placeKind: PlaceKind; id: string } | { kind: 'diver'; id: string };

/**
 * **The address of a queue row.** A new place is its own id; a suggestion, a report and a review are their
 * `editId`, since one place can have several of each and each is its own pane (the server's row
 * always carries it — a row without one falls back to the place, which still opens that place's pane).
 */
export function queueRef(item: QueueItem): QueueRef {
  if (item.item === 'name') return { kind: 'diver', id: item.diver ?? item.placeId };
  return { kind: item.item, placeKind: item.kind, id: item.item === 'place' ? item.placeId : (item.editId ?? item.placeId) };
}

const sameRef = (a: AdminItemRef | null, b: AdminItemRef): boolean =>
  a !== null &&
  a.kind === b.kind &&
  a.id === b.id &&
  (a.kind === 'note' || a.kind === 'diver' || (b.kind !== 'note' && b.kind !== 'diver' && a.placeKind === b.placeKind));

/** Oldest first; a row with no time (the server always gives one) goes last, and ties keep the server's order. */
export function oldestFirst(items: readonly QueueItem[]): QueueItem[] {
  const at = (item: QueueItem) => (item.createdAt === null ? Number.POSITIVE_INFINITY : Date.parse(item.createdAt) || 0);
  return items
    .map((item, order) => ({ item, order }))
    .sort((a, b) => at(a.item) - at(b.item) || a.order - b.order)
    .map(({ item }) => item);
}

function kickerOf(item: QueueItem): string {
  // A review's says why it waits (#43): the kind of place is in its name, and a report or a word is not.
  if (item.item === 'review') {
    return t(`admin.waiting.kicker.${item.origin === 'report' ? 'reportReview' : item.origin === 'update' ? 'reviewUpdate' : item.origin === 'again' ? 'reviewAgain' : 'reviewWord'}`);
  }
  if (item.item === 'name') return t(item.which === 'username' ? 'names.username' : 'names.name');
  const centre = item.kind === 'center';
  const key =
    item.item === 'place'
      ? centre
        ? 'newCentre'
        : 'newSite'
      : item.item === 'suggestion'
        ? centre
          ? 'suggestionCentre'
          : 'suggestionSite'
        : centre
          ? 'reportCentre'
          : 'reportSite';
  return t(`admin.waiting.kicker.${key}`);
}

const REASONS = ['offensive', 'spam', 'personal', 'other'] as const;

/** The marks of one row, in words: what the server flagged, what it knows of the place's past. */
export function marksOf(item: QueueItem): string[] {
  const marks: string[] = [];
  // A review held by a listed word says so in its kicker; one that waits for something else carries the mark.
  if (item.flagged && (item.item !== 'review' || item.origin !== 'word')) marks.push(t('admin.pill.listed'));
  if (item.item === 'place' && item.rejectedAt !== null) marks.push(t('admin.pill.notAddedBefore'));
  if (item.item === 'suggestion' && item.origin === 'late edit') marks.push(t('admin.pill.lateEdit'));
  if (item.item === 'suggestion' && item.origin === 'import') marks.push(t('admin.pill.import'));
  if (item.item !== 'place' && item.placeStatus === 'merged') marks.push(t('admin.pill.placeMerged'));
  if (item.item !== 'place' && item.placeStatus === 'hidden') marks.push(t('admin.pill.placeHidden'));
  if (item.item === 'place' && item.researchRequestedAt !== null) marks.push(t('admin.pill.marked'));
  if (item.item === 'review' && item.approvals > 1) marks.push(t('admin.pill.reports', { count: item.approvals }));
  if (item.item === 'report' || (item.item === 'review' && item.origin === 'report')) {
    const reason = REASONS.find((candidate) => candidate === item.reason) ?? 'other';
    marks.push(t(`admin.pill.${reason}`));
  }
  return marks;
}

export interface WaitingListProps {
  items: readonly QueueItem[];
  filter: WaitingFilter;
  onFilter(filter: WaitingFilter): void;
  selected: AdminItemRef | null;
  onSelect(ref: QueueRef): void;
}

/**
 * **The *Waiting* list as the board draws it** (#56): places in review, suggestions, reports and, since #43, reviews in
 * one list, oldest first, under chips that narrow it (each with its count of the whole queue). A row
 * is the kicker *New site · 3 days*, the name, who it is from (*OpenStreetMap* when nobody), and its
 * marks. Everything about a row that a diver put there is shown as the text it is; nothing here
 * throws on a row with no name or no time.
 */
export function WaitingList({ items, filter, onFilter, selected, onSelect }: WaitingListProps) {
  useT();
  const styles = useStyles(resolveScheme(useColorScheme()));
  const sorted = useMemo(() => oldestFirst(items), [items]);
  const counts: Record<WaitingFilter, number> = { all: items.length, places: 0, suggestions: 0, reports: 0, reviews: 0, names: 0 };
  for (const item of items) counts[FILTER_OF[item.item]] += 1;
  const shown = filter === 'all' ? sorted : sorted.filter((item) => FILTER_OF[item.item] === filter);
  const oldest = ageText(sorted[0]?.createdAt ?? null) ?? '—';

  const chips: { key: WaitingFilter; label: string }[] = [
    { key: 'all', label: t('admin.waiting.chipAll') },
    { key: 'places', label: t('admin.waiting.chipPlaces') },
    { key: 'suggestions', label: t('admin.waiting.chipSuggestions') },
    { key: 'reports', label: t('admin.waiting.chipReports') },
    { key: 'reviews', label: t('admin.waiting.chipReviews') },
    // A name waits only because of a word from the list (#147), so its chip is there while one waits, or
    // while it is the chip chosen.
    ...(counts.names > 0 || filter === 'names' ? [{ key: 'names' as const, label: t('admin.waiting.chipNames') }] : []),
  ];

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.adminListHead}>
        <Text style={styles.adminListTitle} accessibilityRole="header">
          {t('admin.waiting.title')}
        </Text>
        <Text style={styles.adminListSub}>
          {items.length === 0 ? t('admin.waiting.nothing') : t('admin.waiting.subtitle', { count: items.length, age: oldest })}
        </Text>
        <View style={styles.adminChips} accessibilityRole="toolbar" accessibilityLabel={t('admin.waiting.filter')}>
          {chips.map(({ key, label }) => {
            const on = filter === key;
            return (
              <Pressable
                key={key}
                style={pressedStyle(styles, 'pill', [styles.adminChip, on && styles.adminChipSelected])}
                onPress={() => onFilter(key)}
                accessibilityRole="button"
                accessibilityLabel={t('admin.waiting.chipSpoken', { label, count: counts[key] })}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.adminChipLabel, on && styles.adminChipLabelSelected]}>{label}</Text>
                <Text style={[styles.adminChipCount, on && styles.adminChipCountSelected]}>{counts[key]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <ScrollView style={{ flex: 1 }}>
        {shown.length === 0 ? (
          <View style={styles.adminListHead}>
            <Text style={styles.adminRowName}>{t('admin.waiting.empty')}</Text>
            <Text style={styles.adminRowSub}>{t('admin.waiting.emptyText')}</Text>
          </View>
        ) : (
          shown.map((item) => {
            const ref = queueRef(item);
            const on = sameRef(selected, ref);
            const name =
              item.item === 'name'
                ? item.which === 'username'
                  ? `@${item.name ?? ''}`
                  : (item.name ?? '')
                : (item.name ?? (item.kind === 'center' ? unnamedCenter() : unnamedSite()));
            // Who it is from, in one word (#147); a username item names the diver by their name, if any,
            // since its own words are the username.
            const from =
              item.item === 'name' && item.which === 'username'
                ? item.diverName
                : item.item === 'review' && item.origin === 'report'
                  ? t('admin.waiting.reportedBy', { who: diverWord(item.diverUsername, item.diverEmail) ?? t('review.aDiver') })
                  : (diverWord(item.diverUsername, item.diverEmail) ?? t(item.origin === 'import' ? 'admin.waiting.osm' : 'admin.place.fromUnknown'));
            const age = ageText(item.createdAt);
            const kicker = age === null ? kickerOf(item) : [kickerOf(item), age].join(METADATA_SEPARATOR);
            const marks = marksOf(item);
            return (
              <Pressable
                // A diver's name and username can both wait (#147), and both carry the account as their id.
                key={`${item.item}:${item.which ?? ''}:${item.editId ?? item.placeId}`}
                style={pressedStyle(styles, 'row', [styles.adminRow, on && styles.adminRowSelected])}
                onPress={() => onSelect(ref)}
                accessibilityRole="button"
                accessibilityLabel={t('admin.waiting.rowSpoken', { kicker, name })}
                accessibilityState={{ selected: on }}
              >
                <Text style={styles.adminRowKicker}>{kicker}</Text>
                <Text style={styles.adminRowName}>{name}</Text>
                {from !== null && <Text style={styles.adminRowSub}>{from}</Text>}
                {marks.length > 0 && (
                  <View style={styles.adminRowPills}>
                    {marks.map((mark) => (
                      <AdminPill key={mark} text={mark} />
                    ))}
                  </View>
                )}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

/**
 * **The *Waiting* column**: fetches the queue (again whenever a pane acted — `ctx.version`), tells the
 * rail how many wait, and keeps the chip the admin chose across refetches. It keeps showing the last
 * queue while a fresh one loads, so an act does not blank the list.
 */
export function WaitingListView({ ctx }: { ctx: AdminSlotContext }) {
  useT();
  const styles = useStyles(resolveScheme(useColorScheme()));
  const [filter, setFilter] = useState<WaitingFilter>('all');
  const query = useAdminQuery((client) => fetchQueue(client), [ctx.version]);
  // The last queue that arrived, kept while the next loads (state set on the render that sees the new one).
  const [last, setLast] = useState<QueueItem[] | null>(null);
  if (query.data !== null && query.data !== last) setLast(query.data);
  const items = query.data ?? last;
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  });
  useEffect(() => {
    if (query.data !== null) ctxRef.current.setCount('waiting', query.data.length);
  }, [query.data]);

  if (items === null) {
    if (query.state !== 'failed' || query.refusal === null) return <AdminWaiting text={t('admin.gate.checking')} top={0.3} />;
    return (
      <View style={styles.adminListHead}>
        <AdminLine text={refusalText(query.refusal)} onRetry={query.refusal === 'unreachable' ? query.reload : undefined} />
      </View>
    );
  }
  return (
    <WaitingList
      items={items}
      filter={filter}
      onFilter={setFilter}
      selected={ctx.item}
      onSelect={(ref) => ctx.open(ref)}
    />
  );
}
