import { useEffect, useState } from 'react';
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
  /** Its name, how many dives point at it and how many places were merged into it before: the dialog says what follows. */
  name?: string | null;
  dives?: number;
  mergedHere?: number;
  /** The merge went through; `moved` is how many earlier merges went along. */
  onMerged(moved: number): void;
  onCancel(): void;
  /** The place (or the one picked) is no longer there: the caller drops it from the list. */
  onGone?(): void;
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
export function MergeChooser({ kind, placeId, nearby, name = null, dives = 0, mergedHere = 0, onMerged, onCancel, onGone }: MergeChooserProps) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const act = useAdminAct();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<Pick | null>(null);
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
      setPick(null);
      onMerged(result.value ?? 0);
      return;
    }
    if (result.kind === 'ignored') return;
    setPick(null);
    if (result.refusal === 'gone') {
      setLine(refusalText('gone'));
      onGone?.();
      return;
    }
    if (result.refusal !== 'changed') {
      setLine(refusalText(result.refusal));
      return;
    }
    // Changed meanwhile: look at the place again and say which way.
    const fresh = await attempt(act, (client) => fetchPlace(client, kind, placeId));
    const status = fresh.kind === 'done' ? fresh.value?.status : null;
    const why =
      fresh.kind === 'refused' && fresh.refusal === 'gone'
        ? 'tookBack'
        : status === 'merged'
          ? 'merged'
          : status === 'private'
            ? 'tookBack'
            : status === 'hidden'
              ? 'hidden'
              : null;
    if (why === null) {
      setLine(t('admin.merge.notDone', { why: t('admin.merge.survivor') }));
      return;
    }
    setLine(t('admin.merge.notDone', { why: t(`admin.place.why.${why}`) }));
    onGone?.();
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.adminPaneBody}>
        <View style={{ gap: 4 }}>
          <Text style={styles.adminHeadTitle} accessibilityRole="header">
            {t('admin.merge.title')}
          </Text>
          <Text style={styles.adminHeadLine}>{t('admin.merge.sub')}</Text>
        </View>
        {line !== null && <AdminLine text={line} />}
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
              const open = place.status === PUBLIC;
              const label = nameOf(place.name);
              return open ? (
                <Pressable
                  key={place.id}
                  style={pressedStyle(styles, 'row', styles.adminPickRow)}
                  onPress={() => setPick({ id: place.id, name: place.name })}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                >
                  <Text style={styles.adminNearName}>{label}</Text>
                  <Text style={styles.adminNearDistance}>{distanceText(place.distanceM)}</Text>
                </Pressable>
              ) : (
                <View
                  key={place.id}
                  style={[styles.adminFieldRow, styles.adminGreyed]}
                  accessible
                  accessibilityState={{ disabled: true }}
                  accessibilityLabel={[label, t('admin.merge.approveFirst')].join(METADATA_SEPARATOR)}
                >
                  <Text style={styles.adminNearName}>{label}</Text>
                  <Text style={styles.adminNearMeta}>{t('admin.merge.approveFirst')}</Text>
                </View>
              );
            })}
          </View>
        )}
        {query !== '' && (
          <View>
            <ClusterLabel text={t('admin.merge.results')} />
            {hits.state === 'loading' && hits.data === null ? (
              <Text style={styles.adminRowSub}>{t('admin.merge.searching')}</Text>
            ) : results.length === 0 ? (
              <Text style={styles.adminRowSub}>{t('admin.merge.noHits')}</Text>
            ) : (
              results.map((hit) => {
                const label = nameOf(hit.name);
                return (
                  <Pressable
                    key={hit.id}
                    style={pressedStyle(styles, 'row', styles.adminPickRow)}
                    onPress={() => setPick({ id: hit.id, name: hit.name })}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                  >
                    <Text style={styles.adminNearName}>{label}</Text>
                    <Text style={styles.adminNearMeta}>{hit.country ?? ''}</Text>
                  </Pressable>
                );
              })
            )}
          </View>
        )}
        <View style={styles.adminDialogActions}>
          <Pressable
            style={pressedStyle(styles, 'pill', styles.secondaryAction)}
            onPress={onCancel}
            accessibilityRole="button"
            accessibilityLabel={t('admin.dialog.cancel')}
          >
            <Text style={styles.secondaryActionLabel}>{t('admin.dialog.cancel')}</Text>
          </Pressable>
        </View>
      </ScrollView>
      {pick !== null && (
        <AdminDialog
          title={t('admin.merge.dialogTitle', { name: nameOf(name), into: nameOf(pick.name) })}
          text={dialogText(nameOf(pick.name))}
          confirm={t('admin.merge.confirm')}
          onConfirm={() => void merge(pick)}
          onCancel={() => setPick(null)}
          busy={act.busy}
        />
      )}
    </View>
  );
}
