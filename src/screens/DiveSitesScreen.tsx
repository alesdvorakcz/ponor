import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View, useColorScheme, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { RowMark } from '../components/RowMark';
import { SearchCapsule } from '../components/SearchCapsule';
import { symbolName, type PlatformSymbol } from '../components/symbolName';
import { applyPulledDiveSites } from '../db/catalogue';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { searchSites } from '../cloud/searchSites';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { divesOfRow } from '../domain/catalogueDives';
import { type PlaceViewer } from '../domain/placeState';
import { catalogueUnreadable } from '../domain/logbook';
import { foldedRegionNames as foldedRegionNamesOf, regionNames as regionNamesOf } from '../domain/regions';
import { alsoCalled, browseCatalogue } from '../domain/search';
import { siteDiveLookup } from '../domain/siteDives';
import { type DiveSite } from '../domain/types';
import { formatDownloading, formatSiteCount, formatSiteRow, unnamedSite, withAlsoCalled } from '../format/display';
import { type UnitSystem } from '../format/units';
import { useCatalogueSupplement } from '../hooks/useCatalogueSupplement';
import { t, useT } from '../i18n';
import { backToSearch } from '../navigation/leaveScreen';
import { firstParam } from '../navigation/placePick';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';

/** The way out, in the same slot the Map's own capsule glyphs occupy — one glyph, monochrome, in
 * a capsule. Exported so `symbolName.test.tsx` can check the Android half against a real Material
 * name, for the reason `SearchScreen`'s and the centres directory's own close glyphs are. */
export const CLOSE_SITES_GLYPH = { ios: 'xmark', android: 'close' } as const;

/** The × on the inverted *Region* pill that clears the filter (#93) — the board's plain cross, not
 * the field's clear ring: it sits on the pill's own ink. Exported for `symbolName.test.tsx`. */
export const CLEAR_REGION_GLYPH: PlatformSymbol = { ios: 'xmark', android: 'close' };

/**
 * **The dive sites directory** (`/sites`, M3f) — §2.3's *"typing a site or center searches your
 * own history first, then the on-device copy of the community catalogue… live search adds anything
 * newer when online"*, as a screen, for the half of that sentence that never had one.
 *
 * `DiveCentersScreen`'s twin, and deliberately so: they are the same list over the same table
 * shape, they share the browse rule (`browseCatalogue`), the online supplement
 * (`useCatalogueSupplement`) and every style definition, and what they do not share is the content
 * of a row — §6 gives a centre a country and a website, and a site four facts more, which is why
 * `formatSiteRow` is not `formatCenterRow`.
 *
 * Opened from the search page while nothing is typed (#160; from a pill on §3's Map tab, while
 * community sites were switched on, until then) and by a site's page, narrowed to its region. The map
 * shows the sites that have a position and this list shows all of them: the map answers *where*, this
 * answers *which*.
 *
 * ── This is where `search_sites` finally gets a caller ─────────────────────────────────────
 *
 * §5's RPC list opens with `search_sites`. It was written in M2j and **has had no caller since**,
 * a standing item in both M3c's and M3e's reports: the device's own copy has been the whole of the
 * answer for sites, which is fully offline-correct and silently misses every site added since this
 * phone last pulled. `cloud/searchSites.ts` is that caller and this screen is what calls it.
 *
 * ── Device first, and the server fills the device rather than a second list ────────────────
 *
 * The list on screen is **one** query — `useDiveSites()`, the device's own catalogue, live. When
 * the diver has typed something, the supplement asks the server and hands what comes back to
 * `applyPulledDiveSites`; the live query then re-renders with the new rows in it. There is no
 * "local or remote" state on any row, no second ordering, and a site found online is still here
 * the next time this diver is on a boat.
 *
 * ── Not `SearchScreen`, and the difference is one line of behaviour ───────────────────────
 *
 * That screen clears its list on arrival, because the list it would otherwise show is the logbook
 * the diver has just left, and offers this one meanwhile. **This one opens on the whole catalogue**, because a directory is a
 * directory first and a search second. Everything else is that screen's: the field docked at the
 * bottom on the keyboard (§0.6, measured off Messages), the way out beside it, and a pushed route
 * over the tabs so the bottom of the screen is the bottom of the screen.
 *
 * ── The region filter (#93, strip 8's pick A) ──────────────────────────────────────────────
 *
 * A *Region* pill under the title opens **Regions** (`/regions`), which hands its choice back as
 * this route's `region` param (`/sites?region=<id>`, the same link the site page's region line
 * pushes). The param is the filter's one owner: the list and the search narrow to that region, the
 * count follows, and the pill inverts to the region's name with its own × that clears the param. An
 * empty `region` is no filter. Search reads region names too (`browseCatalogue`), so typing *red sea*
 * finds the places in it, filtered or not. The list keeps its alphabet — no ranking by marks here.
 *
 * ── Before the whole catalogue has been here once (#106) ───────────────────────────────────
 *
 * A new device holds no places until its first download is in, so an empty list is not an empty
 * catalogue, and a search of it that finds nothing proves nothing. Until then the page says what the Map
 * says (#158, `useCatalogueDownload`): under the title, that the download runs and what has landed; and
 * when it failed, the card with *Try again* (`CatalogueDownloadNotice`).
 */
export default function DiveSitesScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const units = useUnitSystem();
  const viewer = usePlaceViewer();
  const download = useCatalogueDownload();
  const catalogue = useDiveSites();
  const regions = useDiveRegions();
  const { dives } = useDives();
  const [query, setQuery] = useState('');
  const params = useLocalSearchParams<{ region?: string | string[] }>();
  const askedRegion = firstParam(params.region)?.trim() || null;

  /** §2.3's online supplement — `hooks/useCatalogueSupplement.ts` owns the pause, the cancellation
   * and the silence; this call site owns the pair that has to travel together, and the hook's
   * shared type variable is what stops the sites RPC being handed the centres writer. */
  useCatalogueSupplement(query, searchSites, applyPulledDiveSites);

  // Shown names for the pill; folded ones for search, once per region list (never per keystroke).
  const names = useMemo(() => regionNamesOf(regions.regions), [regions.regions]);
  const folds = useMemo(() => foldedRegionNamesOf(regions.regions), [regions.regions]);
  // **The filter is a region this phone can name.** Until the region list answers, a `region` in the
  // route says nothing at all — no pill, no rows, no count (§10: no answer, no statement) — rather
  // than a wrong label or the whole list for a moment. Once it has, an id the list does not hold
  // (retired, or another build's link) is no filter: the plain pill and the whole directory.
  const waitingForRegions = askedRegion !== null && !regions.resolved;
  const regionName = askedRegion === null || waitingForRegions ? null : (names.get(askedRegion) ?? null);
  const regionId = regionName === null ? null : askedRegion;
  const inRegion = useMemo(
    () => (regionId === null ? catalogue.sites : catalogue.sites.filter((site) => site.regionId === regionId)),
    [catalogue.sites, regionId],
  );
  const shown = waitingForRegions
    ? []
    : browseCatalogue(inRegion, query, (site) => (site.regionId === null ? null : (folds.get(site.regionId) ?? null)));

  // Each row's dives from one pass over the logbook (#184), kept while the diver types: asking every
  // dive of every row drawn was most of what a keystroke cost with a large logbook.
  const diveLookup = useMemo(() => siteDiveLookup(dives), [dives]);

  const close: readonly CapsuleAction[] = [
    { key: 'close-sites', symbol: CLOSE_SITES_GLYPH, label: t('site.close'), onPress: backToSearch },
  ];

  /**
   * The four states this screen can be in, kept visibly distinct for the reason `DivesScreen` and
   * `SearchScreen` keep their own apart: a failed read must never read as "you have none",
   * "nothing typed yet" must never read as "nothing found", and a read that has not answered must
   * state nothing at all (§10 — `useLiveQuery` hands back `[]` before its query returns, so "no
   * sites yet" would be a claim about a database nothing has asked).
   */
  const message = (): string | null => {
    if (catalogue.error !== undefined) return catalogueUnreadable();
    if (!catalogue.resolved || waitingForRegions) return null;
    // **Nothing is missing before everything has been here once** (#106): neither *none yet* nor *no
    // match* is known while the first download runs, or after it failed.
    if (download !== 'done') return null;
    if (catalogue.sites.length === 0) {
      // **One sentence for a guest and a signed-in diver alike** (#28). A site reaches this table
      // two ways: a download, a guest's included since #28, and the create page the dive form's
      // *Site* row leads to (issue #19). So the sentence names the create page and the next sync,
      // for both; that a guest's own new site stays on the phone is said where it is created.
      return t('site.none');
    }
    // A region with nothing in it, and nothing typed, was not a search: say what is true of it.
    if (shown.length === 0) return regionId !== null && query.trim() === '' ? t('site.noneInRegion') : t('site.noMatches');
    return null;
  };

  const note = message();
  /** Whether the list on screen is the device's whole answer: read, and not waiting for a region's name. */
  const answered = catalogue.resolved && catalogue.error === undefined && !waitingForRegions;
  const count = shown.length === 0 ? null : formatSiteCount(shown.length);
  // The count of what is on screen, in the muted mono line every screen in this app hangs under its title.
  // Absent while the read has not answered, for the reason above; absent under a message too, since the
  // message is what the line would otherwise be counting.
  const line = !answered ? null : download === 'running' ? formatDownloading(count) : count;

  return (
    // `padding` on iOS and `height` on Android — RN's own documented pairing, and `SearchScreen`
    // records why this screen needs it at all: the field sits ON the keyboard rather than merely
    // above the fold.
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <FlatList
        // A list of its own for every word (#260), as on the search page and for its reason (`SearchScreen`):
        // handed fewer rows after a scroll it opens at their end, and in a browser that jump is a scroll, which
        // dismisses the keyboard and takes the letters typed next with it. **A region needs none**: its pill
        // stands in the list's own head, so the list is at its top whenever one is chosen or cleared.
        key={query.trim()}
        style={styles.siteScroll}
        data={shown}
        keyExtractor={(site) => site.id}
        ListHeaderComponent={
          <View>
            <Text style={styles.sitesHeading}>{t('site.heading')}</Text>
            {line !== null && <Text style={styles.siteSummary}>{line}</Text>}
            {answered && download === 'failed' && <CatalogueDownloadNotice scheme={scheme} leading={line === null} />}
            {/* The filter, once there is a catalogue to filter — and always while one is on, so its
                × is never out of reach. Nothing while the region list has not answered. */}
            {!waitingForRegions &&
              (regionId !== null || (catalogue.resolved && catalogue.error === undefined && catalogue.sites.length > 0)) && (
                <RegionPill regionName={regionName} scheme={scheme} styles={styles} />
              )}
            {note !== null && (
              <View style={styles.siteEmpty}>
                <Text style={styles.messageText}>{note}</Text>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <SiteRow
            site={item}
            dives={divesOfRow(diveLookup, item).length}
            foundBy={alsoCalled(item, query)}
            units={units}
            viewer={viewer}
            styles={styles}
          />
        )}
        contentContainerStyle={[styles.sitesContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
        // The keyboard is up for the life of this screen and a diver scrolling a directory is
        // reading rather than typing; a TAP must still open the site rather than be spent
        // dismissing the keyboard. Both are `SearchScreen`'s own pair, for its stated reasons.
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />
      {/* Bottom-anchored and in flow rather than absolutely positioned, which is what lets
          KeyboardAvoidingView lift it with the keyboard. `insets.bottom` clears the home indicator
          when the keyboard is down. */}
      <View style={[styles.searchDock, { paddingBottom: insets.bottom + 12 }]}>
        <SearchCapsule scheme={scheme} value={query} onChangeText={setQuery} placeholder={t('site.searchPlaceholder')} />
        <ActionCapsule scheme={scheme} actions={close} />
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * **The *Region* pill** (#93, strip 8): `Region  All` on the surface while nothing is filtered, and
 * pressed, it opens **Regions**. Filtered, it inverts to the region's name — which opens the list
 * again — and its own × (a 48 pt box) that clears the route's `region` param. A long name gives way
 * to the × on one line (it truncates; the × keeps its 48 pt target); at a large text size it wraps (#261).
 *
 * **The plain pill says it opens a page** (#5): the line-size › 6 after *All*. The chosen pill
 * carries only its × — the › already says where it goes. Held, the plain pill — `surface` already —
 * fills `border`; the inverted halves dim, as every inverted control does.
 */
function RegionPill({
  regionName,
  scheme,
  styles,
}: {
  /** The filtering region's name, or null while nothing is filtered. */
  regionName: string | null;
  scheme: ColorScheme;
  styles: Styles;
}) {
  const largeText = useLargeText();
  const open = () => router.push('/regions');
  if (regionName === null) {
    return (
      <View style={styles.regionFilterRow}>
        <Pressable
          style={styles.regionPillBox}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={t('field.labelValue', { label: t('site.region'), value: t('site.regionAll') })}
        >
          {(state) => (
            <View style={pressedStyle(styles, 'card', styles.regionPill)(state)}>
              <Text style={styles.regionPillLabel}>{t('site.region')}</Text>
              <View style={styles.regionPillEnd}>
                <Text style={styles.regionPillValue}>{t('site.regionAll')}</Text>
                <View style={styles.regionPillMark}>
                  <RowMark kind="page" size="line" scheme={scheme} />
                </View>
              </View>
            </View>
          )}
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.regionFilterRow}>
      <View style={styles.regionPillInverted}>
        <View style={styles.regionPillGround} />
        <Pressable
          style={pressedStyle(styles, 'dim', styles.regionPillName)}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={t('field.labelValue', { label: t('site.region'), value: regionName })}
        >
          <Text style={styles.regionPillNameText} numberOfLines={largeText ? undefined : 1}>
            {regionName}
          </Text>
        </Pressable>
        <Pressable
          style={pressedStyle(styles, 'dim', styles.regionPillClear)}
          onPress={() => router.setParams({ region: '' })}
          accessibilityRole="button"
          accessibilityLabel={t('site.clearRegion')}
        >
          {/* 12 pt, the board's 10 pt cross with its stroke; the pill's own inverted ink. */}
          <SymbolView
            name={symbolName(CLEAR_REGION_GLYPH)}
            size={12}
            tintColor={styles.regionPillClearInk.color as ColorValue}
          />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One site in the directory: its name, and what the catalogue and the logbook together know about
 * it (`formatSiteRow` — "CZ · Shore · Fresh · Quarry · 42.0 m · 3 dives", or no second line at
 * all). A site the search found by another name it goes by says which first — *also called Stone
 * Gate · …* — through `withAlsoCalled`, the picker's own words for it (#31).
 *
 * `siteRow` is the row, one definition with the centres directory's (`directoryRow`,
 * theme/styles.ts): the name over its summary on §0.6's hairline. The announcement says what
 * pressing it does rather than merely what the row is called — Settings' own rule for every row
 * that opens something. A list carries no mark (#5, pick 2 B): every row opens its site, and the
 * row answers the finger with `surface`.
 */
function SiteRow({
  site,
  dives,
  foundBy,
  units,
  viewer,
  styles,
}: {
  site: DiveSite;
  dives: number;
  /** The other name the query found this site by (`alsoCalled`), or null. */
  foundBy: string | null;
  units: UnitSystem;
  viewer: PlaceViewer;
  styles: Styles;
}) {
  const name = site.name ?? unnamedSite();
  const summary = withAlsoCalled(foundBy, formatSiteRow(site, dives, units, viewer));
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.siteRow)}
      // Absolute and interpolated, for the reason every other `[id]` link in this app records:
      // expo-router's typed routes check an absolute path against the routes that exist on disk,
      // where a relative one is resolved at runtime and checked against nothing at all.
      onPress={() => router.push(`/site/${site.id}`)}
      accessibilityRole="button"
      accessibilityLabel={t('common.open', { name })}
    >
      <Text style={styles.siteRowName}>{name}</Text>
      {summary !== null && <Text style={styles.siteRowSummary}>{summary}</Text>}
    </Pressable>
  );
}
