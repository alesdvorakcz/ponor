import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { SearchCapsule } from '../components/SearchCapsule';
import { applyPulledDiveCenters } from '../db/catalogue';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { searchCenters } from '../cloud/searchCenters';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { divesOfRow } from '../domain/catalogueDives';
import { centerDiveLookup } from '../domain/centerDives';
import { catalogueUnreadable } from '../domain/logbook';
import { type PlaceViewer } from '../domain/placeState';
import { browseCatalogue } from '../domain/search';
import { useCatalogueSupplement } from '../hooks/useCatalogueSupplement';
import { type DiveCenter } from '../domain/types';
import { formatCenterCount, formatCenterRow, formatDownloading, unnamedCenter } from '../format/display';
import { t, useT } from '../i18n';
import { backToSearch } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/** The way out, in the same slot the Map's own capsule glyphs occupy — one glyph, monochrome,
 * in a capsule. Exported so `symbolName.test.tsx` can check the Android half against a real
 * Material name, for the reason `SearchScreen`'s own close glyph is. */
export const CLOSE_CENTERS_GLYPH = { ios: 'xmark', android: 'close' } as const;

/**
 * **The dive centres directory** (`/centers`, M3c) — §2.3's *"typing a site or center searches
 * your own history first, then the on-device copy of the community catalogue… live search adds
 * anything newer when online"*, as a screen.
 *
 * Opened from the search page while nothing is typed (#160; from a pill on §3's Map tab, while centres
 * were switched on, until then). The map shows the centres that have a position and this list shows
 * all of them: the map answers *where*, this answers *which*.
 *
 * ── Device first, and the server fills the device rather than a second list ────────────────
 *
 * The list on screen is **one** query — `useDiveCenters()`, the device's own catalogue, live.
 * When the diver has typed something, `searchCenters` (cloud/searchCenters.ts) asks the server
 * and hands what comes back to `applyPulledDiveCenters`; the live query then re-renders with the
 * new rows in it. That is §2.3's shape taken literally — *"the device answers first and the
 * server supplements rather than replaces"* — and it is what keeps the screen free of a merge:
 * there is no "local or remote" state on any row, no second ordering, and a centre found online
 * is still here the next time this diver is on a boat.
 *
 * `search_centers` was written in M2j and **had never had a caller**. Its own migration says the
 * rows it returns are byte-for-byte `pull_changes` rows for exactly this reason.
 *
 * ── Not `SearchScreen`, and the difference is one line of behaviour ───────────────────────
 *
 * That screen clears its list on arrival, because the list it would otherwise show is the
 * logbook the diver has just left. **This one opens on the whole catalogue**, because there is
 * nowhere else in the app that catalogue is listed — it is a directory first and a search
 * second. Everything else is that screen's: the field docked at the bottom on the keyboard
 * (§0.6, measured off Messages), the way out beside it, and a pushed route over the tabs so the
 * bottom of the screen is the bottom of the screen.
 */
export default function DiveCentersScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const catalogue = useDiveCenters();
  const { dives } = useDives();
  const viewer = usePlaceViewer();
  const download = useCatalogueDownload();
  const [query, setQuery] = useState('');

  /**
   * **The online supplement**, debounced and fire-and-forget —
   * `hooks/useCatalogueSupplement.ts`, which owns the pause, the cancellation and the silence, and
   * carries the whole of why none of them is reported. It was written out here until the sites
   * directory needed the identical effect (M3f); what stays at this call site is the pair that has
   * to differ, and the hook's shared type variable is what stops the centres RPC being handed the
   * sites writer.
   */
  useCatalogueSupplement(query, searchCenters, applyPulledDiveCenters);

  const shown = browseCatalogue(catalogue.centers, query);

  // Each row's dives from one pass over the logbook (#184), kept while the diver types — the sites
  // directory's reason.
  const diveLookup = useMemo(() => centerDiveLookup(dives), [dives]);

  const close: readonly CapsuleAction[] = [
    { key: 'close-centers', symbol: CLOSE_CENTERS_GLYPH, label: t('centre.close'), onPress: backToSearch },
  ];

  /**
   * The four states this screen can be in, kept visibly distinct for the reason `DivesScreen`
   * and `SearchScreen` keep their own apart: a failed read must never read as "you have none",
   * "nothing typed yet" must never read as "nothing found", and a read that has not answered
   * must state nothing at all (§10 — `useLiveQuery` hands back `[]` before its query returns, so
   * "no centres yet" would be a claim about a database nothing has asked).
   */
  const message = (): string | null => {
    if (catalogue.error !== undefined) return catalogueUnreadable();
    if (!catalogue.resolved) return null;
    // Nothing is missing before everything has been here once (#106), the sites directory's rule.
    if (download !== 'done') return null;
    if (catalogue.centers.length === 0) {
      // **One sentence for a guest and a signed-in diver alike** (#28) — the sites directory's
      // reason: a guest's phone downloads the community's centres too.
      return t('centre.none');
    }
    if (shown.length === 0) return t('centre.noMatches');
    return null;
  };

  const note = message();
  const answered = catalogue.resolved && catalogue.error === undefined;
  const count = shown.length === 0 ? null : formatCenterCount(shown.length);
  // The count of what is on screen, in the muted mono line every screen in this app hangs under its title.
  // Absent while the read has not answered, for the reason above; absent under a message too, since the
  // message is what the line would otherwise be counting. While the first download runs it says so (#106).
  const line = !answered ? null : download === 'running' ? formatDownloading(count) : count;

  return (
    // `padding` on iOS and `height` on Android — RN's own documented pairing, and
    // `SearchScreen` records why this screen needs it at all: the field sits ON the keyboard
    // rather than merely above the fold.
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <FlatList
        // A list of its own for every word (#260), `DiveSitesScreen`'s and for its reason.
        key={query.trim()}
        style={styles.centerScroll}
        data={shown}
        keyExtractor={(center) => center.id}
        ListHeaderComponent={
          <View>
            <Text style={styles.centersHeading}>{t('centre.heading')}</Text>
            {line !== null && <Text style={styles.centerSummary}>{line}</Text>}
            {answered && download === 'failed' && <CatalogueDownloadNotice scheme={scheme} leading={line === null} />}
            {note !== null && (
              <View style={styles.centerEmpty}>
                <Text style={styles.messageText}>{note}</Text>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <CenterRow
            center={item}
            dives={divesOfRow(diveLookup, item).length}
            viewer={viewer}
            styles={styles}
          />
        )}
        contentContainerStyle={[styles.centersContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
        // The keyboard is up for the life of this screen and a diver scrolling a directory is
        // reading rather than typing; a TAP must still open the centre rather than be spent
        // dismissing the keyboard. Both are `SearchScreen`'s own pair, for its stated reasons.
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />
      {/* Bottom-anchored and in flow rather than absolutely positioned, which is what lets
          KeyboardAvoidingView lift it with the keyboard. `insets.bottom` clears the home
          indicator when the keyboard is down. */}
      <View style={[styles.searchDock, { paddingBottom: insets.bottom + 12 }]}>
        <SearchCapsule scheme={scheme} value={query} onChangeText={setQuery} placeholder={t('centre.searchPlaceholder')} />
        <ActionCapsule scheme={scheme} actions={close} />
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * One centre in the directory: its name, and what the catalogue and the logbook together know
 * about it (`formatCenterRow` — "Croatia · 3 dives", or no second line at all).
 *
 * `centerRow` is the row, one definition with the sites directory's (`directoryRow`,
 * theme/styles.ts): the name over its summary on §0.6's hairline. The announcement says what
 * pressing it does rather than merely what the row is called — Settings' own rule for every row
 * that opens something.
 */
function CenterRow({
  center,
  dives,
  viewer,
  styles,
}: {
  center: DiveCenter;
  dives: number;
  viewer: PlaceViewer;
  styles: Styles;
}) {
  const name = center.name ?? unnamedCenter();
  const summary = formatCenterRow(center, dives, viewer);
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.centerRow)}
      // Absolute and interpolated, for the reason every other `[id]` link in this app records:
      // expo-router's typed routes check an absolute path against the routes that exist on disk,
      // where a relative one is resolved at runtime and checked against nothing at all.
      onPress={() => router.push(`/center/${center.id}`)}
      accessibilityRole="button"
      accessibilityLabel={t('common.open', { name })}
    >
      <Text style={styles.centerRowName}>{name}</Text>
      {summary !== null && <Text style={styles.centerRowSummary}>{summary}</Text>}
    </Pressable>
  );
}
