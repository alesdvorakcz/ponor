import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, useColorScheme } from 'react-native';

import { searchPlaces, type PlaceHit } from '../../cloud/admin';
import type { PlaceKind } from '../../domain/placePicker';
import { shortDate } from '../../format/adminFormat';
import { countryName, METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT, type TranslationKey } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminLine, refusalText } from './AdminLine';
import { AdminWaiting } from './AdminWaiting';

/** The most hits one search asks for (the server's cap): it has no offset, so a longer list is a narrower search. */
export const PLACES_LIMIT = 100;
const DEBOUNCE_MS = 250;

/** The four statuses the server keeps a place in, as the chips word them. */
const STATUSES = [
  { status: 'active', chip: 'statusPublic' },
  { status: 'pending', chip: 'statusReview' },
  { status: 'hidden', chip: 'statusHidden' },
  { status: 'merged', chip: 'statusMerged' },
] as const;

const KICKER_SUFFIX: Readonly<Record<string, string>> = {
  active: 'Public',
  pending: 'Review',
  hidden: 'Hidden',
  merged: 'Merged',
  notAdded: 'NotAdded',
};

/** *Site · public*, *Centre · merged*, *Site · not added*: the kind and the status; the kind alone for a status this build does not know. */
export function placeKicker(kind: PlaceKind, status: string | null): string {
  const base = kind === 'center' ? 'centre' : 'site';
  const suffix = status === null ? undefined : KICKER_SUFFIX[status];
  return t(`admin.places.kicker.${suffix === undefined ? base : `${base}${suffix}`}` as TranslationKey);
}

/** *Croatia · 14 dives*, or the dives alone when the place has no country. */
export function countryDivesLine(countryCode: string | null, diveCount: number): string {
  const country = countryCode === null ? null : (countryName(countryCode) ?? countryCode);
  const dives = t('admin.places.rowDives', { count: diveCount });
  return country === null ? dives : [country, dives].join(METADATA_SEPARATOR);
}

function subOf(hit: PlaceHit): string {
  if (hit.status === 'merged') return hit.mergedIntoName === null ? '' : t('admin.places.rowInto', { name: hit.mergedIntoName });
  if (hit.status === 'pending') return hit.creatorEmail ?? t('admin.place.fromUnknown');
  return countryDivesLine(hit.country, hit.dives);
}

/**
 * **The *Places* list as the board draws it** (#56): a search over every site or centre the server
 * holds (never a diver's *Only me* place), under a kind chip (*Sites · Centres*, one) and status chips
 * (*Public · In review · Hidden · Merged*, any; none means all four). With nothing typed it lists the
 * newest 100 of the kind chip, newest on top, each row's kicker ending in the day the place was added;
 * a name searches by name instead. The server has no offset, so a full answer of 100 says so — newest
 * 100 with nothing typed, only the first 100 for a name. The list asks again after a pane acted
 * (`ctx.version`).
 */
export function PlacesListView({ ctx }: { ctx: AdminSlotContext }) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const [text, setText] = useState('');
  const [typed, setTyped] = useState('');
  const [kind, setKind] = useState<PlaceKind>('site');
  const [statuses, setStatuses] = useState<readonly string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => setTyped(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const asked = STATUSES.map((entry) => entry.status).filter((status) => statuses.includes(status));
  const query = useAdminQuery<PlaceHit[]>(
    (client) =>
      searchPlaces(client, { query: typed === '' ? null : typed, kind, statuses: asked.length === 0 ? null : asked, limit: PLACES_LIMIT }),
    [typed, kind, asked.join(',')],
  );

  // After a pane acted the list asks again, keeping the hits on screen (a changed search clears them).
  const seenVersion = useRef(ctx.version);
  const { reload } = query;
  useEffect(() => {
    if (seenVersion.current === ctx.version) return;
    seenVersion.current = ctx.version;
    reload();
  }, [ctx.version, reload]);

  const toggle = (status: string) =>
    setStatuses((before) => (before.includes(status) ? before.filter((entry) => entry !== status) : [...before, status]));

  const chip = (label: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      style={pressedStyle(styles, 'pill', [styles.adminChip, on && styles.adminChipSelected])}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.adminChipLabel, on && styles.adminChipLabelSelected]}>{label}</Text>
    </Pressable>
  );

  const hits = query.data ?? [];
  const unnamed = kind === 'center' ? unnamedCenter() : unnamedSite();
  const selected = ctx.item !== null && ctx.item.kind === 'place-page' ? ctx.item : null;
  // A read on its way: the ring in the middle of the list, not a line among the rows.
  const waiting = query.data === null && query.state !== 'failed';

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.adminListHead}>
        <Text style={styles.adminListTitle} accessibilityRole="header">
          {t('admin.places.title')}
        </Text>
        <TextInput
          style={styles.adminSearchInput}
          value={text}
          onChangeText={setText}
          placeholder={t('admin.places.search')}
          accessibilityLabel={t('admin.places.search')}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <View style={[styles.adminChips, { alignItems: 'center' }]}>
          <View style={styles.adminChipGroup} accessibilityRole="toolbar" accessibilityLabel={t('admin.places.filterKind')}>
            {chip(t('admin.places.kindSites'), kind === 'site', () => setKind('site'))}
            {chip(t('admin.places.kindCentres'), kind === 'center', () => setKind('center'))}
          </View>
          <View style={styles.adminChipDivider} />
          <View style={styles.adminChipGroup} accessibilityRole="toolbar" accessibilityLabel={t('admin.places.filterStatus')}>
            {STATUSES.map(({ status, chip: key }) => chip(t(`admin.places.${key}`), statuses.includes(status), () => toggle(status)))}
          </View>
        </View>
        <Text style={styles.adminOrderLine}>{t(typed === '' ? 'admin.places.orderNewest' : 'admin.places.orderByName')}</Text>
      </View>
      {waiting ? (
        <AdminWaiting text={t(typed === '' ? 'admin.places.loadingNewest' : 'admin.places.searching')} top={0.3} />
      ) : (
        <ScrollView style={{ flex: 1 }}>
          {query.state === 'failed' && query.data === null ? (
            <View style={styles.adminListHead}>
              <AdminLine
                text={query.refusal === null ? refusalText('unreachable') : refusalText(query.refusal)}
                onRetry={query.refusal === null || query.refusal === 'unreachable' ? query.reload : undefined}
              />
            </View>
          ) : hits.length === 0 ? (
            <View style={styles.adminListHead}>
              <Text style={styles.adminRowName}>{t('admin.places.empty')}</Text>
              <Text style={styles.adminRowSub}>{t('admin.places.emptyText')}</Text>
            </View>
          ) : (
            <>
              {hits.map((hit) => {
                const on = selected !== null && selected.id === hit.id && selected.placeKind === hit.kind;
                const spoken = placeKicker(hit.kind, hit.status);
                const day = shortDate(hit.createdAt);
                const kicker = day === '' ? spoken : [spoken, day].join(METADATA_SEPARATOR);
                const name = hit.name !== null && hit.name.trim() !== '' ? hit.name : unnamed;
                const sub = subOf(hit);
                return (
                  <Pressable
                    key={`${hit.kind}:${hit.id}`}
                    style={pressedStyle(styles, 'row', [styles.adminRow, on && styles.adminRowSelected])}
                    onPress={() => ctx.open({ kind: 'place-page', placeKind: hit.kind, id: hit.id })}
                    accessibilityRole="button"
                    accessibilityLabel={t('admin.places.rowSpoken', { kicker: spoken, name })}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={styles.adminRowKicker}>{kicker}</Text>
                    <Text style={styles.adminRowName}>{name}</Text>
                    {sub !== '' && <Text style={styles.adminRowSub}>{sub}</Text>}
                  </Pressable>
                );
              })}
              {hits.length >= PLACES_LIMIT && (
                <View style={styles.adminListHead}>
                  <Text style={styles.adminRowSub}>
                    {typed === '' ? t('admin.places.cappedNewest') : t('admin.places.capped', { count: PLACES_LIMIT })}
                  </Text>
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}
