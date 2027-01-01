import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { DiveRow } from '../components/DiveRow';
import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { PlaceRow } from '../components/place/PlaceRow';
import { RowMark } from '../components/RowMark';
import { SearchCapsule } from '../components/SearchCapsule';
import { useCatalogueDownload, useFirstLogbookDownload } from '../cloud/catalogueDownload';
import { searchCenters } from '../cloud/searchCenters';
import { searchSites } from '../cloud/searchSites';
import { useLogbookViewer } from '../cloud/useLogbookViewer';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { applyPulledDiveCenters, applyPulledDiveSites } from '../db/catalogue';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useUnitSystem } from '../db/useUnitSystem';
// M3m: whether the keyboard is covering the bottom edge, which is what decides whether the
// dock below still has a home indicator to clear (`liftedBottomInset`).
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { useCatalogueSupplement } from '../hooks/useCatalogueSupplement';
import { addedPlaces } from '../domain/addedPlaces';
import { divesOfRow } from '../domain/catalogueDives';
import { centerDiveLookup } from '../domain/centerDives';
import { todayCalendarDate } from '../domain/datetime';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { foldedRegionNames } from '../domain/regions';
import { searchGroups, shownOf, type FoundPlace, type SearchGroupKey } from '../domain/searchGroups';
import { siteDiveLookup } from '../domain/siteDives';
import { type Dive } from '../domain/types';
import {
  formatAddedCount,
  formatCenterCount,
  formatFoundCenter,
  formatFoundFigure,
  formatFoundSite,
  formatSearchGroupTitle,
  formatSiteCount,
  unnamedCenter,
  unnamedSite,
} from '../format/display';
import { figureText } from '../format/units';
import { t, useT } from '../i18n';
import { backToDives } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { liftedBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/** The way out, in the same slot the Dives screen's magnifier occupies at the other end of
 * the app — one glyph, monochrome, in a capsule. `symbolName` (components/symbolName.ts)
 * owns the per-platform key; this is only which symbol. */
/* Exported so `symbolName.test.tsx` can check the `android` half against a real Material
 * name — see `DivesScreen`'s two for why no suite that renders this screen can. */
export const CLOSE_SEARCH_GLYPH = { ios: 'xmark', android: 'close' } as const;

/** One line of what was found: a group's heading, a place, a dive, a group's *Show all N*, a sentence, or the
 * card of a first download that failed (#106). */
type Line =
  | { type: 'title'; key: string; group: SearchGroupKey; count: number }
  | { type: 'place'; key: string; kind: 'site' | 'center'; found: FoundPlace }
  | { type: 'dive'; key: string; dive: Dive }
  | { type: 'showAll'; key: string; group: SearchGroupKey; count: number }
  | { type: 'note'; key: string; text: string }
  | { type: 'download'; key: string };

const note = (text: string): Line => ({ type: 'note', key: text, text });

const NOTHING_OPENED: ReadonlySet<SearchGroupKey> = new Set();

/**
 * **Search** (DESIGN.md §3, §0.6): one typed word over the sites, the diver's own dives and the centres
 * (#165; the dives alone until then), as a screen rather than a mode on the list. It is the main way to a
 * place by its name, as the Map is by where it is, and it opens from both tabs.
 *
 * **What is found, in which order and how much of it is `domain/searchGroups.ts`'.** This page owns the
 * words (`format/display.ts`), the ways off it, and what is said when there is less than all to search.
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
 * Dives and from the Map, and it has the room while nothing is typed. **Under them, once there is one, the
 * places the diver added** (#150), which are in both lists and told apart in neither.
 *
 * **Both catalogues ask the server as well**, as their own lists do (`useCatalogueSupplement`): a place
 * added since this phone's last sync lands in the table and so among the rows.
 *
 * The dives found are a **flat list, not trips.** `groupIntoTrips` answers "which dives belong
 * together", which is the right question for a logbook read in order and the wrong one for
 * matches gathered from across it — a search for "Blue Hole" spanning four years would draw
 * a header per trip and bury the rows that were asked for.
 */
export default function SearchScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const units = useUnitSystem();
  const { dives, numbers, resolved, error } = useDives();
  // Task 6's row sparkline map — its own hook, read alongside `useDives()` with neither of its
  // own `resolved`/`error` consulted: a failed sample-series read must not blank this screen
  // the way a failed DIVES read does.
  const { shapes } = useDiveSampleShapes();
  const sites = useDiveSites();
  const centres = useDiveCenters();
  const { regions } = useDiveRegions();
  const download = useCatalogueDownload();
  const logbook = useFirstLogbookDownload();
  const viewer = usePlaceViewer();
  const insets = useSafeAreaInsets();
  // M3m — read here rather than inside the dock's style, so the one screen that knows about
  // the keyboard is the one that owns the layout it changes.
  const keyboardShown = useKeyboardShown();
  const [query, setQuery] = useState('');

  useCatalogueSupplement(query, searchSites, applyPulledDiveSites);
  useCatalogueSupplement(query, searchCenters, applyPulledDiveCenters);

  // Trimmed only to decide whether anything was actually typed — `searchGroups` owns what a
  // query MEANS (domain/search.ts), and is handed the diver's text unchanged.
  const word = query.trim();
  const asked = word !== '';
  // The groups listed whole: the ones whose *Show all N* was pressed, and one that stood alone (below).
  const [opened, setOpened] = useState(NOTHING_OPENED);
  // Another word is another question, and its groups begin at three again.
  const type = (text: string) => {
    setQuery(text);
    if (text.trim() !== word) setOpened(NOTHING_OPENED);
  };
  const openWhole = (group: SearchGroupKey) => setOpened(new Set([...opened, group]));

  /**
   * **What is not among the groups and could be**: a catalogue or a logbook that cannot be read, and a
   * first download of either still running or not come at all, the places' in the Map's words (#158). Said under whatever
   * was found, so a word that finds two dives while the places are on their way never reads as a word
   * that finds two dives.
   *
   * **A first download of the places that failed is the card the lists and the Map draw**, with its *Try again*
   * (#106), and not a sentence. Not over a catalogue of which nothing can be read: no download makes it
   * readable.
   */
  const missing: Line[] = [];
  const unreadable = sites.error !== undefined || centres.error !== undefined;
  const downloadFailed = download === 'failed' && (sites.error === undefined || centres.error === undefined);
  if (unreadable) missing.push(note(catalogueUnreadable()));
  if (download === 'running') missing.push(note(t('map.downloading')));
  if (downloadFailed) missing.push({ type: 'download', key: 'download' });
  // `logbookUnreadable` (domain/logbook.ts), not a literal: four screens say this about
  // this hook's own `error`, and three spellings of it had already appeared.
  if (error) missing.push(note(logbookUnreadable()));
  // An account's dives come down after its sign-in, over a catalogue a guest already had.
  else if (logbook === 'running') missing.push(note(t('detail.downloading')));
  else if (logbook === 'failed') missing.push(note(t('search.logbookPartly')));
  /** Whether all three tables are here whole, and every one of them has said so: a table that has not
   * answered yet is not an empty one, and a group beside it does not stand alone. */
  const complete =
    missing.length === 0 && resolved && sites.resolved && centres.resolved && download === 'done' && logbook === 'done';

  const regionNames = useMemo(() => foldedRegionNames(regions), [regions]);
  const siteOf = useMemo(() => new Map(sites.sites.map((site) => [site.id, site])), [sites.sites]);
  const centreOf = useMemo(() => new Map(centres.centers.map((centre) => [centre.id, centre])), [centres.centers]);
  const today = todayCalendarDate();
  const { signedIn, userId } = viewer;
  const groups = useMemo(
    () =>
      searchGroups({
        query,
        dives,
        sites: sites.sites,
        centres: centres.centers,
        viewer: { signedIn, userId },
        today,
        foldedRegionNames: regionNames,
        opened,
        complete,
      }),
    [query, dives, sites.sites, centres.centers, signedIn, userId, today, regionNames, opened, complete],
  );

  // **A group that stood alone stays whole when another joins it**: the server's answer can bring a place
  // the phone did not have, and twelve dives being read would fold to three under the finger.
  const [alone, ...others] = groups;
  if (alone !== undefined && others.length === 0 && alone.rows.length > shownOf(alone.count, false) && !opened.has(alone.key)) openWhole(alone.key);

  // What a place's own list counts at it, every paired dive and not only those that have happened.
  const atSite = useMemo(() => siteDiveLookup(dives), [dives]);
  const atCentre = useMemo(() => centerDiveLookup(dives), [dives]);

  const close: readonly CapsuleAction[] = [
    { key: 'close-search', symbol: CLOSE_SEARCH_GLYPH, label: t('search.close'), onPress: backToDives },
  ];

  /**
   * **What is said when a word finds nothing, and only what is known** (§10, and #106's rule for every
   * search over the catalogue). *Nothing matches your search* takes all three tables whole. With the
   * places missing it is the dives alone that do not match, and not even they while the logbook is not
   * all here; before the tables have answered, nothing is said at all.
   */
  const nothingFound = (): Line[] => {
    const divesWhole = resolved && !error && logbook === 'done';
    if (missing.length > 0) return divesWhole ? [note(t('dives.noMatches')), ...missing] : missing;
    return complete ? [note(t('search.noMatches'))] : [];
  };

  const lines: Line[] = groups.flatMap((group): Line[] => [
    { type: 'title', key: group.key, group: group.key, count: group.count },
    ...(group.key === 'dives'
      ? group.rows.map((dive): Line => ({ type: 'dive', key: `dive:${dive.id}`, dive }))
      : group.rows.map((found): Line => ({ type: 'place', key: `${group.key}:${found.row.id}`, kind: group.key === 'sites' ? 'site' : 'center', found }))),
    ...(group.rows.length < group.count ? [{ type: 'showAll', key: `${group.key}:all`, group: group.key, count: group.count } as const] : []),
  ]);
  lines.push(...missing);

  /**
   * **How many a list holds, or nothing until that is known** (§10): while the first download runs, or
   * after it failed, what has landed is not the catalogue's size, and a read that has not answered or
   * could not be made is not a nought.
   */
  const known = (read: { resolved: boolean; error: Error | undefined }, count: number): number | null =>
    download === 'done' && read.resolved && read.error === undefined ? count : null;

  // What the diver added themselves (#150). Theirs come down with the logbook, so it is that download the
  // count waits for; a guest's have been here from the start.
  const { signedIn: kept, userId: keeper } = useLogbookViewer();
  const added = useMemo(
    () => addedPlaces(sites.sites, centres.centers, { signedIn: kept, userId: keeper }),
    [sites.sites, centres.centers, kept, keeper],
  );
  const addedKnown = logbook === 'done' && sites.resolved && centres.resolved && !unreadable;

  /** The line under the lists: what a typed word searches, unless something is missing from it. */
  const underLists = missing[0] ?? note(t('search.prompt'));

  const placeLine = (kind: 'site' | 'center', found: FoundPlace): string | null => {
    const id = found.row.id;
    const site = kind === 'site' ? siteOf.get(id) : undefined;
    if (site !== undefined) return formatFoundSite(found, site, divesOfRow(atSite, site).length, units, viewer);
    const centre = kind === 'center' ? centreOf.get(id) : undefined;
    return centre === undefined ? null : formatFoundCenter(found, centre, divesOfRow(atCentre, centre).length, units, viewer);
  };

  const renderLine = (line: Line) => {
    switch (line.type) {
      case 'title':
        return <Text style={styles.searchGroupTitle}>{formatSearchGroupTitle(line.group, line.count)}</Text>;
      case 'note':
        return (
          <View style={styles.searchNote}>
            <Text style={styles.searchNoteText}>{line.text}</Text>
          </View>
        );
      case 'download':
        return <CatalogueDownloadNotice scheme={scheme} leading />;
      case 'dive':
        return (
          <DiveRow
            dive={line.dive}
            number={numbers.get(line.dive.id)}
            points={shapes.get(line.dive.id)}
            scheme={scheme}
            units={units}
            onPress={(id) => router.push(`/dive/${id}`)}
          />
        );
      case 'place': {
        const figure = formatFoundFigure(line.found, line.kind, units);
        const { id, name } = line.found.row;
        return (
          <PlaceRow
            name={name ?? (line.kind === 'site' ? unnamedSite() : unnamedCenter())}
            meta={placeLine(line.kind, line.found)}
            end={figure === null ? null : <Text style={styles.pickerRowFigure}>{figure}</Text>}
            styles={styles}
            onPress={() => router.push(line.kind === 'site' ? `/site/${id}` : `/center/${id}`)}
          />
        );
      }
      case 'showAll': {
        const words = t('picker.showAll', { count: line.count });
        return (
          <Pressable
            style={pressedStyle(styles, 'row', styles.pickerActionRowShort)}
            onPress={() => openWhole(line.group)}
            accessibilityRole="button"
            // Two groups can offer the same words, so the announcement says whose they are.
            accessibilityLabel={t('field.labelValue', { label: formatSearchGroupTitle(line.group, line.count), value: words })}
          >
            <Text style={styles.pickerRowMeta}>{words}</Text>
          </Pressable>
        );
      }
    }
  };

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
          <Text style={styles.searchGroupTitle}>{t('search.browse')}</Text>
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
          {/* Only for a diver who has added something: to anybody else it would be a row about nothing. */}
          {added.length > 0 && (
            <BrowseRow
              name={t('added.heading')}
              count={addedKnown ? added.length : null}
              say={() => formatAddedCount(added) ?? ''}
              onPress={() => router.push('/added')}
              scheme={scheme}
              styles={styles}
            />
          )}
          {renderLine(underLists)}
        </ScrollView>
      ) : groups.length === 0 && !downloadFailed ? (
        <View style={styles.centerFill}>
          {nothingFound().map((line) => (
            <Text key={line.key} style={styles.messageText}>
              {line.type === 'note' ? line.text : null}
            </Text>
          ))}
        </View>
      ) : (
        <FlatList
          // **A list of its own for every word**, so each starts at its top: one scrolled far down keeps its
          // offset when it is handed a shorter list, and would open on the last group. Scrolling it up
          // instead costs the browser the keyboard: react-native-web dismisses it at any scroll, not only
          // a finger's, and the letters typed next went nowhere (the independent review of PR #257).
          key={word}
          // Nothing found over a failed download stands here too, and not in the middle of the page: the card is
          // a page's width, and at a large text size it has to scroll.
          data={groups.length === 0 ? nothingFound() : lines}
          keyExtractor={(line) => line.key}
          renderItem={({ item }) => renderLine(item)}
          contentContainerStyle={styles.searchResults}
          // The keyboard is up for the whole life of this screen, and a diver scrolling a
          // list of results is reading rather than typing — RN's default here is 'none',
          // which leaves the keyboard covering half the results it just produced.
          keyboardDismissMode="on-drag"
          // ...but a TAP on a result must still open it rather than being spent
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
        <SearchCapsule scheme={scheme} value={query} onChangeText={type} placeholder={t('search.field')} autoFocus />
        <ActionCapsule scheme={scheme} actions={close} />
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * One of the lists the page offers while nothing is typed (#160, #150): the list's own title, how many it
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
