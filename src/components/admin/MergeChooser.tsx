import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, useColorScheme } from 'react-native';

import {
  fetchPlace,
  mergePlace,
  searchPlaces,
  type NearbyPlace,
  type PlaceHit,
} from '../../cloud/admin';
import type { PlaceKind } from '../../domain/placePicker';
import { distanceText } from '../../format/adminFormat';
import { METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { useAdminAct } from '../../hooks/useAdminAct';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { t, useT } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { AdminDialog } from './AdminDialog';
import { AdminLine, refusalText } from './AdminLine';
import { ClusterLabel } from './AdminRows';
import { attempt } from './attempt';

const PUBLIC = 'active';
const IN_REVIEW = 'pending';
const SEARCH_LIMIT = 20;
const DEBOUNCE_MS = 250;

export interface MergeChooserProps {
  kind: PlaceKind;
  /** The place that is merged away. */
  placeId: string;
  /** Its neighbours as `admin_place` lists them: public ones can be picked, ones in review are shown greyed. */
  nearby: readonly NearbyPlace[];
  /** Its name, how many dives point at it and how many places were merged into it before: the confirmation says what follows, so none of them has a default. */
  name: string | null;
  dives: number;
  mergedHere: number;
  /**
   * The place's status as the chooser opened: `pending` from a place in review, `active` from a public
   * place's own pane. A 55000 refusal with the place still in that status is about the one picked.
   */
  placeStatus: 'pending' | 'active';
  /** What the pane shows above the chooser, as the board does: the place's header and its map. */
  head?: ReactNode;
  /** The merge went through; `moved` is how many earlier merges went along. */
  onMerged(moved: number): void;
  onCancel(): void;
  /** The place can no longer be merged (gone, merged meanwhile, taken back): the pane drops its acts and shows `line`. */
  onGone?(line: string): void;
}

interface Pick {
  id: string;
  name: string | null;
}

/**
 * **Choosing where a place is merged into** (#56): the nearby **public** places to pick from, greyed
 * with *approve it first* where one is still in review, and a search over every public place
 * (`admin_search_places` with `active`). A pick opens the confirmation, which says what happens to
 * the place's dives and how many earlier merges go along; the merge cannot be undone. Used by a place in
 * review (*Merge into…*) and by a public place's own pane.
 *
 * A refusal is worded from what the place is now (it was merged meanwhile, or taken back, or the one
 * picked is not public after all) — never a bare "changed".
 */
export function MergeChooser({ kind, placeId, nearby, name, placeStatus, dives, mergedHere, head, onMerged, onCancel, onGone }: MergeChooserProps) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const act = useAdminAct();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<Pick | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const hits = useAdminQuery<PlaceHit[]>(
    (client) =>
      query === ''
        ? Promise.resolve([])
        : searchPlaces(client, { query, kind, statuses: [PUBLIC], limit: SEARCH_LIMIT }),
    [query, kind],
  );
  const results = (hits.data ?? []).filter((hit) => hit.id !== placeId && hit.status === PUBLIC);

  const unnamed = kind === 'center' ? unnamedCenter() : unnamedSite();
  const nameOf = (value: string | null) => (value !== null && value.trim() !== '' ? value : unnamed);
  const neighbours = nearby.filter((place) => place.id !== placeId && (place.status === PUBLIC || place.status === IN_REVIEW));

  const dialogText = (into: string): string => {
    const parts = [t('admin.merge.leaves', { name: nameOf(name) })];
    parts.push(dives > 0 ? t('admin.merge.dives', { count: dives, into }) : t('admin.merge.noDives'));
    if (mergedHere > 0) parts.push(t('admin.merge.earlier', { count: mergedHere }));
    parts.push(t('admin.merge.undone'));
    return parts.join(' ');
  };

  async function merge(target: Pick) {
    setLine(null);
    const result = await attempt(act, (client) => mergePlace(client, kind, placeId, target.id));
    if (result.kind === 'done') {
      setConfirming(false);
      onMerged(result.value ?? 0);
      return;
    }
    if (result.kind === 'ignored') return;
    setConfirming(false);
    if (result.refusal === 'gone') {
      onGone?.(refusalText('gone'));
      return;
    }
    if (result.refusal !== 'changed') {
      setLine(refusalText(result.refusal));
      return;
    }
    // Refused as changed: look at the place again and say which way. A place that is P0002 to the
    // admin was taken back by its creator.
    const fresh = await attempt(act, (client) => fetchPlace(client, kind, placeId));
    if (fresh.kind === 'refused' && fresh.refusal === 'gone') {
      onGone?.(t('admin.merge.notDone', { why: t('admin.place.why.tookBack') }));
      return;
    }
    if (fresh.kind !== 'done' || fresh.value === undefined) {
      setLine(refusalText(fresh.kind === 'refused' ? fresh.refusal : 'changed'));
      return;
    }
    const status = fresh.value.status;
    if (status === placeStatus) {
      // Still what it was: the one picked is what refused. Clear the pick and read the candidates again.
      setPick(null);
      if (query !== '') hits.reload();
      setLine(t('admin.merge.notDone', { why: t('admin.merge.survivor') }));
      return;
    }
    const why = status === 'merged' ? 'merged' : status === 'hidden' ? 'hidden' : status === 'active' ? 'public' : 'changed';
    const line = t('admin.merge.notDone', { why: t(`admin.place.why.${why}`) });
    // Gone from the pane that opened the chooser: a place in review is anything but still in review;
    // a public one only merged or hidden.
    if (placeStatus === 'pending' || why === 'merged' || why === 'hidden') onGone?.(line);
    else setLine(line);
  }

  const radio = (id: string, label: string, sub: string, on: boolean, chosen: Pick) => (
    <Pressable
      key={id}
      style={pressedStyle(styles, 'row', styles.adminPickRow)}
      onPress={() => setPick(chosen)}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
    >
      <View style={styles.adminRadio}>{on && <View style={styles.adminRadioDot} />}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.adminNearName}>{label}</Text>
        <Text style={styles.adminNearMeta}>{sub}</Text>
      </View>
    </Pressable>
  );

  return (
    <View style={styles.adminPane}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        {head}
        {line !== null && <AdminLine text={line} />}
        <View style={{ gap: 4 }}>
          <ClusterLabel text={t('admin.merge.title')} />
          <Text style={styles.adminHeadLine}>{t('admin.merge.sub')}</Text>
        </View>
        <TextInput
          style={styles.adminSearchInput}
          value={text}
          onChangeText={setText}
          placeholder={t('admin.merge.search')}
          accessibilityLabel={t('admin.merge.search')}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {neighbours.length > 0 && (
          <View>
            <ClusterLabel text={t('admin.merge.nearby')} />
            {neighbours.map((place) => {
              const label = nameOf(place.name);
              return place.status === PUBLIC ? (
                radio(
                  place.id,
                  label,
                  [t('admin.place.nbPublic'), distanceText(place.distanceM)].join(METADATA_SEPARATOR),
                  pick?.id === place.id,
                  { id: place.id, name: place.name },
                )
              ) : (
                <View
                  key={place.id}
                  style={[styles.adminPickRow, styles.adminGreyed]}
                  accessible
                  accessibilityState={{ disabled: true }}
                  accessibilityLabel={[label, t('admin.merge.approveFirst')].join(METADATA_SEPARATOR)}
                >
                  <View style={[styles.adminRadio, styles.adminRadioOff]} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.adminNearName}>{label}</Text>
                    <Text style={styles.adminNearMeta}>{t('admin.merge.approveFirst')}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
        {query !== '' && (
          <View>
            <ClusterLabel text={t('admin.merge.results')} />
            {hits.state === 'failed' ? (
              <AdminLine
                text={hits.refusal === null ? refusalText('unreachable') : refusalText(hits.refusal)}
                onRetry={hits.reload}
              />
            ) : hits.data === null ? (
              <Text style={styles.adminRowSub}>{t('admin.merge.searching')}</Text>
            ) : results.length === 0 ? (
              <Text style={styles.adminRowSub}>{t('admin.merge.noHits')}</Text>
            ) : (
              results.map((hit) =>
                radio(
                  hit.id,
                  nameOf(hit.name),
                  [t('admin.place.nbPublic'), ...(hit.country === null ? [] : [hit.country])].join(METADATA_SEPARATOR),
                  pick?.id === hit.id,
                  { id: hit.id, name: hit.name },
                ),
              )
            )}
          </View>
        )}
      </ScrollView>
      <View style={styles.adminActionBar}>
        <Pressable
          style={pressedStyle(styles, 'pill', styles.action)}
          onPress={() => setConfirming(true)}
          disabled={pick === null || act.busy}
          accessibilityRole="button"
          accessibilityLabel={pick === null ? t('admin.place.mergeInto') : t('admin.merge.intoButton', { name: nameOf(pick.name) })}
          accessibilityState={{ disabled: pick === null || act.busy }}
        >
          <Text style={styles.actionLabel}>
            {pick === null ? t('admin.place.mergeInto') : t('admin.merge.intoButton', { name: nameOf(pick.name) })}
          </Text>
        </Pressable>
        <Pressable
          style={pressedStyle(styles, 'pill', styles.secondaryAction)}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel={t('admin.dialog.cancel')}
        >
          <Text style={styles.secondaryActionLabel}>{t('admin.dialog.cancel')}</Text>
        </Pressable>
      </View>
      {confirming && pick !== null && (
        <AdminDialog
          title={t('admin.merge.dialogTitle', { name: nameOf(name), into: nameOf(pick.name) })}
          text={dialogText(nameOf(pick.name))}
          confirm={t('admin.merge.confirm')}
          onConfirm={() => void merge(pick)}
          onCancel={() => setConfirming(false)}
          busy={act.busy}
        />
      )}
    </View>
  );
}
