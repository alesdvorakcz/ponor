import { useState } from 'react';
import { router } from 'expo-router';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { DiveRow } from '../components/DiveRow';
import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { RowMark } from '../components/RowMark';
import { SearchCapsule } from '../components/SearchCapsule';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
// M3m: whether the keyboard is covering the bottom edge, which is what decides whether the
// dock below still has a home indicator to clear (`liftedBottomInset`).
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { logbookUnreadable } from '../domain/logbook';
import { useUnitSystem } from '../db/useUnitSystem';
import { searchDives } from '../domain/search';
import { formatCenterCount, formatSiteCount } from '../format/display';
import { figureText } from '../format/units';
import { t, useT } from '../i18n';
import { backToDives } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { liftedBottomInset, makeStyles, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** The way out, in the same slot the Dives screen's magnifier occupies at the other end of
 * the app — one glyph, monochrome, in a capsule. `symbolName` (components/symbolName.ts)
 * owns the per-platform key; this is only which symbol. */
/* Exported so `symbolName.test.tsx` can check the `android` half against a real Material
 * name — see `DivesScreen`'s two for why no suite that renders this screen can. */
export const CLOSE_SEARCH_GLYPH = { ios: 'xmark', android: 'close' } as const;

/**
 * Searching the logbook (DESIGN.md §3), as a screen rather than a mode on the list.
 *
 * **Measured off iOS 26 Messages by the owner, not recalled.** Tapping the magnifier there
 * does not slide a field under the header: the list clears, the screen becomes a search
 * mode, and the field is anchored at the **bottom**, gaining a caret and a way out beside
 * it. It sits exactly where the keyboard rises, so the input is next to both the thumb and
 * the keys. §0.6 already rejected a field at the top of this app once, for its own reason —
 * it was the brightest object on the screen and the furthest control from the thumb — and
 * this arrangement is that finding and Messages' agreeing.
 *
 * **The trigger and the field are two different decisions, and only the trigger moved.** §3's
 * note puts the magnifier in the top-right capsule beside the `+`, which is what keeps the
 * bottom strip free for four tabs; this screen is what that magnifier opens.
 *
 * **A pushed route rather than a mode on `DivesScreen`**, for one reason that decides it:
 * the field has to ride above the keyboard, and on the list there is a native tab bar
 * between the two. Pushed over the tabs — exactly as the dive form is (§3: "four tabs plus
 * a full-screen dive form") — the bottom of the screen is the bottom of the screen, and
 * `KeyboardAvoidingView` has nothing to negotiate with. It also keeps the list screen free
 * of a second mode: `DivesScreen` no longer holds a query, a field, or a hidden filter.
 *
 * **The list clears on arrival**, as Messages' does: an empty query shows a prompt rather
 * than the whole logbook. A screen that opened showing every dive would look like the list
 * the diver just left, and the first keystroke would appear to delete most of it.
 *
 * **What stands there instead is the way to the two lists** (#160, the owner's pick 1 A): *Browse*,
 * with *Dive sites* and *Dive centres* under it. Until then each had a pill over the map, and only
 * while the map's filter showed that kind. This page is where a diver looks for a place, it opens from
 * Dives and from the Map, and it has the room while nothing is typed.
 *
 * Results are a **flat list, not trips.** `groupIntoTrips` answers "which dives belong
 * together", which is the right question for a logbook read in order and the wrong one for
 * matches gathered from across it — a search for "Blue Hole" spanning four years would draw
 * a header per trip and bury the rows that were asked for.
 */
export default function SearchScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const units = useUnitSystem();
  const { dives, numbers, error } = useDives();
  // Task 6's row sparkline map — its own hook, read alongside `useDives()` with neither of its
  // own `resolved`/`error` consulted: a failed sample-series read must not blank this screen
  // the way a failed DIVES read does.
  const { shapes } = useDiveSampleShapes();
  const sites = useDiveSites();
  const centres = useDiveCenters();
  const download = useCatalogueDownload();
  const insets = useSafeAreaInsets();
  // M3m — read here rather than inside the dock's style, so the one screen that knows about
  // the keyboard is the one that owns the layout it changes.
  const keyboardShown = useKeyboardShown();
  const [query, setQuery] = useState('');

  // Trimmed only to decide whether anything was actually typed — `searchDives` owns what a
  // query MEANS (domain/search.ts), and is handed the diver's text unchanged.
  const asked = query.trim() !== '';
  const matching = asked ? searchDives(dives, query) : [];

  const close: readonly CapsuleAction[] = [
    { key: 'close-search', symbol: CLOSE_SEARCH_GLYPH, label: t('search.close'), onPress: backToDives },
  ];

  // The three states a diver can be in here, kept visibly distinct for the same reason
  // DivesScreen keeps its own three apart: a failed read must never read as "no matches",
  // and "nothing typed yet" must never read as "nothing found".
  // (Nothing typed is the browse rows' own state, below, and not one of these sentences.)
  const body = () => {
    if (!asked) return null;
    if (error) {
      // `logbookUnreadable` (db/useDives.ts), not a literal: four screens say this about
      // this hook's own `error`, and three spellings of it had already appeared.
      return <Text style={styles.messageText}>{logbookUnreadable()}</Text>;
    }
    if (matching.length === 0) {
      return <Text style={styles.messageText}>{t('dives.noMatches')}</Text>;
    }
    return null;
  };

  const message = body();

  /**
   * **How many a list holds, or nothing until that is known** (§10): while the first download runs, or
   * after it failed, what has landed is not the catalogue's size, and a read that has not answered or
   * could not be made is not a nought.
   */
  const known = (read: { resolved: boolean; error: Error | undefined }, count: number): number | null =>
    download === 'done' && read.resolved && read.error === undefined ? count : null;

  /**
   * The line under the two lists: what a typed word searches, unless there is something the diver has to
   * know first — a logbook that cannot be read, or, in the Map's own words, a catalogue still on its way
   * or not come at all (#158). The lists can be opened meanwhile. **A download that failed is the card the
   * lists and the Map draw**, with its *Try again* (#106), in the line's place.
   */
  const note = error
    ? logbookUnreadable()
    : download === 'running'
      ? t('map.downloading')
      : t('search.prompt');
  const downloadFailed = !error && download === 'failed';

  return (
    // `padding` on iOS is the behaviour that actually moves a bottom-anchored element clear
    // of the keyboard; on Android the window resizes and `height` is the one that does not
    // double-count it. Both are RN's own documented pairing, and this is the app's only
    // screen where a control has to sit ON the keyboard rather than merely above the fold.
    <KeyboardAvoidingView
      // The top clearance comes from the device, not the sheet (`screenTopInset`,
      // theme/styles.ts): `insets` is already read below for the dock's own bottom
      // clearance, and this is the same device answering the other end of the screen.
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {!asked ? (
        // Scrolls, for a small phone at a large text size with the keyboard up; and a press on a row
        // opens it rather than being spent on the keyboard, as on a result below.
        <ScrollView
          style={styles.siteScroll}
          contentContainerStyle={styles.searchResults}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.searchBrowseTitle}>{t('search.browse')}</Text>
          <BrowseRow
            name={t('site.heading')}
            count={known(sites, sites.sites.length)}
            say={formatSiteCount}
            onPress={() => router.push('/sites')}
            scheme={scheme}
            styles={styles}
          />
          <BrowseRow
            name={t('centre.heading')}
            count={known(centres, centres.centers.length)}
            say={formatCenterCount}
            onPress={() => router.push('/centers')}
            scheme={scheme}
            styles={styles}
          />
          {downloadFailed ? (
            <CatalogueDownloadNotice scheme={scheme} leading />
          ) : (
            <View style={styles.searchBrowseNote}>
              <Text style={styles.searchBrowseNoteText}>{note}</Text>
            </View>
          )}
        </ScrollView>
      ) : message !== null ? (
        <View style={styles.centerFill}>{message}</View>
      ) : (
        <FlatList
          data={matching}
          keyExtractor={(dive) => dive.id}
          renderItem={({ item }) => (
            <DiveRow
              dive={item}
              number={numbers.get(item.id)}
              points={shapes.get(item.id)}
              scheme={scheme}
              units={units}
              onPress={(id) => router.push(`/dive/${id}`)}
            />
          )}
          contentContainerStyle={styles.searchResults}
          // The keyboard is up for the whole life of this screen, and a diver scrolling a
          // list of results is reading rather than typing — RN's default here is 'none',
          // which leaves the keyboard covering half the results it just produced.
          keyboardDismissMode="on-drag"
          // ...but a TAP on a result must still open that dive rather than being spent
          // dismissing the keyboard, which is what the default 'never' would do.
          keyboardShouldPersistTaps="handled"
        />
      )}
      {/* Bottom-anchored, and in flow rather than absolutely positioned: that is what lets
          KeyboardAvoidingView above lift it with the keyboard.

          **`insets.bottom` is spent only while there is an indicator left to clear** (M3m).
          It used to be added unconditionally, and on this screen the keyboard is up from the
          moment it opens — the field autofocuses — so the whole inset went on clearing a home
          indicator the keys were already covering, and the dock rode that much higher than it
          belonged. `liftedBottomInset` (theme/styles.ts) is the one owner of that rule. */}
      <View style={[styles.searchDock, { paddingBottom: liftedBottomInset(insets.bottom, 12, keyboardShown) }]}>
        <SearchCapsule scheme={scheme} value={query} onChangeText={setQuery} autoFocus />
        <ActionCapsule scheme={scheme} actions={close} />
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * One of the two lists the page offers while nothing is typed (#160): the list's own title, how many it
 * holds once that is known, and the › of a row that opens a page (#5).
 */
function BrowseRow({
  name,
  count,
  say,
  onPress,
  scheme,
  styles,
}: {
  name: string;
  count: number | null;
  /** The count as it is announced: *4148 sites*, where the row shows the figure alone. */
  say: (count: number) => string;
  onPress: () => void;
  scheme: ColorScheme;
  styles: Styles;
}) {
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.searchBrowseRow)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count === null ? name : t('field.labelValue', { label: name, value: say(count) })}
    >
      <Text style={styles.searchBrowseName}>{name}</Text>
      {count !== null && <Text style={styles.searchBrowseCount}>{figureText(count)}</Text>}
      <View style={styles.rowMarkAfterGap}>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}
