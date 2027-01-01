import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { ShareAll } from '../components/place/ShareAll';
import { SearchCapsule } from '../components/SearchCapsule';
import { useCatalogueDownload, useFirstLogbookDownload } from '../cloud/catalogueDownload';
import { useLogbookViewer } from '../cloud/useLogbookViewer';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { addedGroups, addedPlaces, type AddedPlace } from '../domain/addedPlaces';
import { divesOfRow } from '../domain/catalogueDives';
import { centerDiveLookup } from '../domain/centerDives';
import { catalogueUnreadable } from '../domain/logbook';
import { type PlaceState } from '../domain/placeState';
import { foldedRegionNames } from '../domain/regions';
import { alsoCalled } from '../domain/search';
import { siteDiveLookup } from '../domain/siteDives';
import {
  formatAddedCount,
  formatAddedGroupTitle,
  formatAddedPlace,
  formatDownloading,
  unnamedCenter,
  unnamedSite,
  withAlsoCalled,
} from '../format/display';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { t, useT } from '../i18n';
import { backToSearch } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { liftedBottomInset, screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/** The way out, in the slot the two lists have theirs. Exported so `symbolName.test.tsx` can check the
 * Android half against a real Material name, as it does theirs. */
export const CLOSE_ADDED_GLYPH = { ios: 'xmark', android: 'close' } as const;

type Line = { type: 'title'; key: string; state: PlaceState; places: readonly AddedPlace[] } | { type: 'place'; key: string; added: AddedPlace };

/**
 * **Added by you** (`/added`, #150): the sites and the centres the diver added, on one page, by where each
 * stands. Until it, a place that had been approved was one of thousands, and nothing told it apart.
 *
 * **A page of its own, and not a view inside the two lists** (the owner's pick 1 A on board b150): a diver asks
 * what they added and not which kind it was. Search opens it, from a row that is there only once there is
 * something to show.
 *
 * **What is listed, in which order and under which heading is `domain/addedPlaces.ts`'**, and the words are
 * `format/display.ts`'. The heading says where a place stands, so its row does not. A row opens the place's
 * page, which is where anything is done about it, but for one act: ***Share all*** beside what only the diver
 * sees (#126, `ShareAll`). It is offered while the page holds all of them, so neither under a typed word nor
 * before the places are here.
 *
 * **The places of an account come down with its logbook** and not with the catalogue a guest already has, so
 * what is said before they are here follows `useFirstLogbookDownload`: that they are on their way, or that they
 * did not come, and never that nothing was added. **In the catalogue's words while that is missing too, and in
 * the logbook's once it is not**: somebody who used Ponor as a guest has every site and centre when they sign
 * in, and is not told that those did not download. A guest's own were made on this phone, and it says nothing
 * of a download to them.
 */
export default function AddedPlacesScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const units = useUnitSystem();
  const { signedIn, userId } = useLogbookViewer();
  const nobodyIsSignedIn = !usePlaceViewer().signedIn;
  const download = useFirstLogbookDownload();
  const catalogueIsHere = useCatalogueDownload() === 'done';
  const sites = useDiveSites();
  const centres = useDiveCenters();
  const { regions } = useDiveRegions();
  const { dives } = useDives();
  const [query, setQuery] = useState('');

  const added = useMemo(
    () => addedPlaces(sites.sites, centres.centers, { signedIn, userId }),
    [sites.sites, centres.centers, signedIn, userId],
  );
  const names = useMemo(() => foldedRegionNames(regions), [regions]);
  // Whose places these are is not known before it is known who is signed in, and nothing is listed until then.
  const groups = download === 'unread' ? [] : addedGroups(added, query, names);
  const atSite = useMemo(() => siteDiveLookup(dives), [dives]);
  const atCentre = useMemo(() => centerDiveLookup(dives), [dives]);

  const lines = groups.flatMap((group): Line[] => [
    { type: 'title', key: group.state, state: group.state, places: group.places },
    ...group.places.map((one): Line => ({ type: 'place', key: `${one.kind}:${one.place.id}`, added: one })),
  ]);

  const unreadable = sites.error !== undefined || centres.error !== undefined;
  /** Whether what is on screen is the phone's whole answer: both tables read. */
  const answered = sites.resolved && centres.resolved && !unreadable;

  /** Whether the page holds every place the diver added, and so whether *all* of them can be said. */
  const whole = answered && download === 'done' && query.trim() === '';

  /** The logbook alone did not come, which the search page says in the same words. The card about the catalogue
   * would be untrue over a whole one, and has nothing to ask for once the session ended by itself: no cycle
   * brings the places then until the diver is back. */
  const logbookFailed = download === 'failed' && (catalogueIsHere || nobodyIsSignedIn);

  /** What is said where the rows would be, and only what is known (§10, and #106's rule for every list). */
  const message = (): string | null => {
    if (unreadable) return catalogueUnreadable();
    if (!answered) return null;
    if (logbookFailed) return t('search.logbookPartly');
    if (download !== 'done') return null;
    if (added.length === 0) return t('added.none');
    return groups.length === 0 ? t('search.noMatches') : null;
  };
  const note = message();
  const count = formatAddedCount(groups.flatMap((group) => group.places));
  const coming = count === null && catalogueIsHere ? t('detail.downloading') : formatDownloading(count);
  const line = !answered ? null : download === 'running' ? coming : count;

  const close: readonly CapsuleAction[] = [
    { key: 'close-added', symbol: CLOSE_ADDED_GLYPH, label: t('added.close'), onPress: backToSearch },
  ];

  return (
    // The two lists' own pairing: the field sits ON the keyboard.
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <FlatList
        // A list of its own for every word, as on the search page and for its reason (`SearchScreen`): handed
        // fewer rows after a scroll it would open at their end, and in a browser that jump is a scroll, which
        // dismisses the keyboard and takes the letters typed next with it.
        key={query.trim()}
        style={styles.siteScroll}
        data={lines}
        keyExtractor={(one) => one.key}
        ListHeaderComponent={
          <View>
            <Text style={styles.sitesHeading}>{t('added.heading')}</Text>
            {line !== null && <Text style={styles.siteSummary}>{line}</Text>}
            {answered && download === 'failed' && !logbookFailed && (
              <CatalogueDownloadNotice scheme={scheme} leading={line === null} />
            )}
            {note !== null && (
              <View style={styles.siteEmpty}>
                <Text style={styles.messageText}>{note}</Text>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) =>
          item.type === 'title' ? (
            <ShareAll
              scheme={scheme}
              title={formatAddedGroupTitle(item.state, item.places.length)}
              places={item.state === 'onlyYours' && whole ? item.places : []}
              signedIn={!nobodyIsSignedIn}
            />
          ) : (
            <AddedRow
              added={item.added}
              summary={withAlsoCalled(
                item.added.kind === 'site' ? alsoCalled(item.added.place, query) : null,
                formatAddedPlace(
                  item.added,
                  (item.added.kind === 'site' ? divesOfRow(atSite, item.added.place) : divesOfRow(atCentre, item.added.place)).length,
                  units,
                ),
              )}
              styles={styles}
            />
          )
        }
        contentContainerStyle={[styles.sitesContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />
      <View style={[styles.searchDock, { paddingBottom: liftedBottomInset(insets.bottom, 12, keyboardShown) }]}>
        <SearchCapsule scheme={scheme} value={query} onChangeText={setQuery} placeholder={t('added.searchPlaceholder')} />
        <ActionCapsule scheme={scheme} actions={close} />
      </View>
    </KeyboardAvoidingView>
  );
}

/** One place: a row of the two lists (`directoryRow`), and it opens the place's page as theirs do. */
function AddedRow({ added, summary, styles }: { added: AddedPlace; summary: string | null; styles: Styles }) {
  const { kind, place } = added;
  const name = place.name ?? (kind === 'site' ? unnamedSite() : unnamedCenter());
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.siteRow)}
      onPress={() => router.push(kind === 'site' ? `/site/${place.id}` : `/center/${place.id}`)}
      accessibilityRole="button"
      accessibilityLabel={t('common.open', { name })}
    >
      <Text style={styles.siteRowName}>{name}</Text>
      {summary !== null && <Text style={styles.siteRowSummary}>{summary}</Text>}
    </Pressable>
  );
}
