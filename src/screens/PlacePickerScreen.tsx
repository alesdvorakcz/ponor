import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  useColorScheme,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ClearFieldControl } from '../components/ClearFieldControl';
import { PickerMap } from '../components/PickerMap';
import { symbolName, type PlatformSymbol } from '../components/symbolName';
import { searchCenters, searchCentersNear } from '../cloud/searchCenters';
import { searchSites, searchSitesNear } from '../cloud/searchSites';
import { type Cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { applyPulledDiveCenters, applyPulledDiveSites } from '../db/catalogue';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useDiveSite } from '../db/useDiveSite';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { todayCalendarDate } from '../domain/datetime';
import { catalogueUnreadable } from '../domain/logbook';
import { pointOf, regionFor, type MapPoint } from '../domain/mapSites';
import { pickerMapOpening } from '../domain/pickerMap';
import { foldedRegionNames as foldedRegionNamesOf } from '../domain/regions';
import {
  NEAR_ME_RADIUS_KM,
  NO_REGION_NAMES,
  pickerGroups,
  pickerMapPlaces,
  type PickerMapPlace,
  type PickerGroupKey,
  type PickerPlace,
  type PickerRow,
  type PlaceKind,
} from '../domain/placePicker';
import { type DiveSite } from '../domain/types';
import {
  formatCreatePlaceMeta,
  formatDistance,
  formatPickerFigure,
  formatPickerGroupTitle,
  formatPickerMeta,
  NO_FIGURE,
  unnamedCenter,
  unnamedSite,
  type PickerWording,
} from '../format/display';
import { roughPositionRefusalSentence } from '../format/positionRefusal';
import { useCatalogueSupplement, useNearbySupplement } from '../hooks/useCatalogueSupplement';
import { useMapOpening } from '../hooks/useMapOpening';
import { t, useT } from '../i18n';
import {
  completePlacePick,
  firstParam,
  forgetPlacePick,
  placePickRequest,
  type PlacePickRequest,
} from '../navigation/placePick';
import { roughPosition, type PositionOutcome, type PositionRefusal } from '../platform/location';
import { pressedStyle } from '../theme/pressed';
import { themeFor, resolveScheme } from '../theme/resolve';
import { makeStyles, screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** The page's three glyphs, monochrome, through `symbolName` like every other in the app. Exported
 * so `symbolName.test.tsx` can pin their Android and web names. */
export const PICKER_SEARCH_GLYPH: PlatformSymbol = { ios: 'magnifyingglass', android: 'search' };
export const PICKED_PLACE_GLYPH: PlatformSymbol = { ios: 'checkmark', android: 'check' };
export const CREATE_PLACE_GLYPH: PlatformSymbol = { ios: 'plus', android: 'add' };

/**
 * Near me's server question, at module scope with its radius bound. `useNearbySupplement` has no
 * delay and re-runs whenever its function arguments change identity, so an inline lambda here
 * would ask the server on every render.
 */
const NEAR_ME_RADIUS_M = NEAR_ME_RADIUS_KM * 1000;
const searchSitesNearMe = (cloud: Cloud, point: MapPoint) => searchSitesNear(cloud, point, NEAR_ME_RADIUS_M);
const searchCentersNearMe = (cloud: Cloud, point: MapPoint) => searchCentersNear(cloud, point, NEAR_ME_RADIUS_M);

/**
 * The create page for `kind`, carrying the form's token and the typed name — `/site/new` or
 * `/center/new`, which complete the same request two screens up. Checked by typed routes. From a
 * pin on the map (#30) it carries the point too, to five decimals — the app's coordinates'
 * precision (`formatCoordinates`), about a metre — and the page opens on it (`pointFromParams`).
 */
function newPlaceHref(kind: PlaceKind, token: string, name: string, at?: MapPoint): Href {
  const pathname = kind === 'site' ? '/site/new' : '/center/new';
  if (at === undefined) return { pathname, params: { token, name } };
  return {
    pathname,
    params: { token, name, latitude: at.latitude.toFixed(5), longitude: at.longitude.toFixed(5) },
  };
}

/** *Near me*: off (perhaps having just said why), asking the device, or on with a fix. */
type NearMe =
  | { state: 'off'; refusal: PositionRefusal | null }
  | { state: 'locating' }
  | { state: 'on'; fix: MapPoint };

/** One line of the list: a group's header, a place, *No centre*, or *Create "…"*. */
type PickerItem =
  | { type: 'title'; key: string; text: string }
  | { type: 'place'; key: string; group: PickerGroupKey; row: PickerRow }
  | { type: 'noCenter'; key: string }
  | { type: 'create'; key: string; name: string };

/**
 * **Choose a site / Choose a centre** (`/pick/site`, `/pick/center`; issue #19) — the page the dive
 * form's *Site* and *Centre* rows push, and the one way a place reaches a dive: picked from the
 * list, or created through the *Create "…"* row. The site-picker design's *The picker page* is the
 * description this follows.
 *
 * ── The list is `pickerGroups`', the page decides nothing about it ─────────────────────────
 *
 * Which rows, under which heading, in what order, which one is checked — all of that is
 * `domain/placePicker.ts`, run over the device's catalogue (live, so a row the supplement or the
 * create page writes appears as it lands) and the diver's dives, less the one being edited. The
 * call is memoised here on its inputs, and the dives it is handed stay the same array until the
 * logbook changes, which is what lets it sort the logbook once and reuse that while the diver
 * types (#36). What this page owns is the wording (`format/display.ts`), the three ways off it,
 * and *Near me*.
 *
 * ── Each page reads the one table it lists (#36) ──────────────────────────────────────────
 *
 * `SitePicker` reads the sites table; `CentrePicker` the centres table and, by id, the one site the
 * dive is paired to, which *Near [site]* is measured from. Neither reads the other's whole table.
 * So a pull into the centres costs the site page nothing; a pull into the sites still re-runs the
 * centre page's one-row read (`useLiveQuery` re-queries on any change to its table) and, with it, a
 * grouping pass — one row read and a few milliseconds, where it used to be the whole sites table.
 * The kind is fixed per route (`/pick/site`, `/pick/center`), so the choice between them never
 * flips under mounted hooks.
 *
 * ── Three ways off, and the form hears about one ────────────────────────────────────────────
 *
 * A pick (a row, or *No centre*) completes the form's request through `navigation/placePick.ts`,
 * which hands the form the place and closes this page. `‹ Cancel` and swipe-back forget the request
 * and leave the form as it was. *Create* pushes the create page with the same token and the typed
 * name, and that page completes the request itself. A token the registry no longer knows (a JS
 * reload under an open page) costs only the *Selected* line and the centre picker's *Near [site]*:
 * the list, the search and *Create* work, and a pick simply closes the page.
 *
 * ── Near me asks the device only when pressed ───────────────────────────────────────────────
 *
 * `roughPosition`, never `currentPosition` — the fix sorts a 50 km list and is stored nowhere. A
 * second press while the first is out is ignored rather than asked again, and a fix that lands after
 * the page closed is dropped.
 */
export default function PlacePickerScreen({ kind }: { kind: PlaceKind }) {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = firstParam(params.token) ?? '';
  // Read once: completing the request forgets it, and the page should not lose its *Selected*
  // line in the moment between the pick and the page closing.
  const [request] = useState(() => placePickRequest(token));
  return kind === 'site' ? (
    <SitePicker token={token} request={request} />
  ) : (
    <CentrePicker token={token} request={request} />
  );
}

interface PickerSource {
  token: string;
  request: PlacePickRequest | null;
}

/** The site page's reads: the sites table and the region list, and nothing of the centres' (#36).
 * The regions name the places a diver finds by typing a region (#93, strip 8); a region list that
 * could not be read finds nothing by region and costs the page nothing else. */
function SitePicker({ token, request }: PickerSource) {
  const { sites, resolved, error } = useDiveSites();
  const { regions } = useDiveRegions();
  // Folded once per region list, never per keystroke (`foldedRegionNames`).
  const foldedRegionNames = useMemo(() => foldedRegionNamesOf(regions), [regions]);
  return (
    <PickerPage
      kind="site"
      token={token}
      request={request}
      places={sites}
      catalogue={{ resolved, error }}
      pairedSite={null}
      foldedRegionNames={foldedRegionNames}
    />
  );
}

/** The centre page's reads: the centres table, and the dive's one site by id for *Near [site]* (#36). */
function CentrePicker({ token, request }: PickerSource) {
  const { centers, resolved, error } = useDiveCenters();
  const pairedSite = useDiveSite(request?.dive.siteId ?? null);
  return (
    <PickerPage
      kind="center"
      token={token}
      request={request}
      places={centers}
      catalogue={{ resolved, error }}
      pairedSite={pairedSite}
      foldedRegionNames={NO_REGION_NAMES}
    />
  );
}

interface PickerPageProps extends PickerSource {
  kind: PlaceKind;
  /** The table this page lists, live. */
  places: readonly PickerPlace[];
  /** That table's read state (`useDiveSites` / `useDiveCenters`' own two fields). */
  catalogue: { resolved: boolean; error: Error | undefined };
  /** The centre picker's *Near [site]* anchor: the site the dive is paired to, or null. */
  pairedSite: DiveSite | null;
  /** Each region's folded name by its id, for search (#93); `NO_REGION_NAMES` on the centre page. */
  foldedRegionNames: ReadonlyMap<string, string>;
}

function PickerPage({ kind, token, request, places, catalogue, pairedSite, foldedRegionNames }: PickerPageProps) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const units = useUnitSystem();
  const { dives, resolved: divesResolved } = useDives();
  const { session } = useAuthSession();
  const [query, setQuery] = useState('');
  const [nearMe, setNearMe] = useState<NearMe>({ state: 'off', refusal: null });
  const fix = nearMe.state === 'on' ? nearMe.fix : null;
  // **The map (#30)**: off, asking the phone where the diver is, or open on a region — with the
  // refusal, when the phone said no (`useMapOpening`). The web build's map is a stub, so it offers
  // none.
  const { opening: mapOpening, open: openMap, close: closeMap } = useMapOpening();
  const mapOn = mapOpening.state !== 'closed';
  const mapAsking = mapOpening.state === 'asking';
  const mapOffered = Platform.OS !== 'web';

  // §2.3's online supplement, for the table this page is choosing from and never the other: each
  // pair is handed a blank query or no point when it is not this page's, which asks nothing.
  useCatalogueSupplement(kind === 'site' ? query : '', searchSites, applyPulledDiveSites);
  useCatalogueSupplement(kind === 'center' ? query : '', searchCenters, applyPulledDiveCenters);
  const askingSitesNear = useNearbySupplement(kind === 'site' ? fix : null, searchSitesNearMe, applyPulledDiveSites);
  const askingCentersNear = useNearbySupplement(
    kind === 'center' ? fix : null,
    searchCentersNearMe,
    applyPulledDiveCenters,
  );
  const askingNear = askingSitesNear || askingCentersNear;

  // The centre picker's *Near [site]*: the site the dive is paired to, when it has a position.
  const nearSite = useMemo(() => (pairedSite === null ? null : pointOf(pairedSite)), [pairedSite]);

  // **The dive under edit is not history**, the form's rule (DiveFormScreen.tsx's `history`)
  // carried here. A diver who paired a dive with the wrong site, their only dive there, and opens
  // it to put that right would otherwise find the wrong site under *Dived here*, counted from the
  // very pairing they are undoing. The *Selected* line already shows what the dive holds now.
  const editingId = request?.dive.diveId ?? null;
  const history = useMemo(
    () => (editingId === null ? dives : dives.filter((d) => d.id !== editingId)),
    [dives, editingId],
  );

  const signedIn = session !== null;
  const userId = session?.user.id ?? null;
  const selectedId = request?.selected?.id ?? null;
  // *Dived here* counts only dives that have happened (`hasHappened`, #40's review); read per
  // render as the Stats tab reads it, and a string, so the memo below moves only when the day does.
  const today = todayCalendarDate();
  const groups = useMemo(
    () =>
      pickerGroups({
        kind,
        places,
        dives: history,
        query,
        selectedId,
        near: fix,
        nearSite,
        viewer: { signedIn, userId },
        today,
        foldedRegionNames,
      }),
    [kind, places, history, query, selectedId, fix, nearSite, signedIn, userId, today, foldedRegionNames],
  );

  // What the map draws: every place the search finds that has a position, as the list's own rows
  // (`pickerMapPlaces`). Asked only while the map is on.
  const mapPlacesFor = useCallback(
    (forQuery: string): PickerMapPlace[] =>
      pickerMapPlaces({
        kind,
        places,
        dives: history,
        query: forQuery,
        selectedId,
        near: fix,
        nearSite,
        viewer: { signedIn, userId },
        today,
        foldedRegionNames,
      }),
    [kind, places, history, selectedId, fix, nearSite, signedIn, userId, today, foldedRegionNames],
  );
  const mapPlaces = useMemo(() => (mapOn ? mapPlacesFor(query) : []), [mapOn, mapPlacesFor, query]);

  // A fix that lands after the page has gone is dropped; leaving by swipe-back forgets the request
  // exactly as `‹ Cancel` does, so the registry does not keep a closed page's request.
  const alive = useRef(true);
  const locating = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      forgetPlacePick(token);
    };
  }, [token]);

  // **The first way off the page wins.** A second completion is already nothing — the registry
  // settles a token once (`navigation/placePick.ts`) — but the other ways off are plain navigation
  // and are not: `‹ Cancel` landing while a pick's dismiss is under way would `back()` past the
  // form, a pick landing while *Create* is pushing would dismiss the create page and leave this one
  // standing on a settled token, and a second *Create* would stack two create pages. So a pick, *No
  // centre*, `‹ Cancel` and *Create* each claim this before acting and do nothing once it is
  // claimed. *Create* is the one way off that can come back — `‹ Back` on the create page returns
  // here with the query intact — so the claim is released whenever the page is focused again.
  const leaving = useRef(false);
  useFocusEffect(
    useCallback(() => {
      leaving.current = false;
    }, []),
  );
  const once = (go: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    go();
  };

  const toggleNearMe = () => {
    // A second press while the device is still answering asks nothing (Review Focus 1); the ref
    // rather than the state, because two taps can land before the re-render that would show it.
    if (locating.current) return;
    if (nearMe.state === 'on') {
      setNearMe({ state: 'off', refusal: null });
      return;
    }
    locating.current = true;
    setNearMe({ state: 'locating' });
    void (async () => {
      let outcome: PositionOutcome;
      try {
        outcome = await roughPosition();
      } catch {
        outcome = { found: false, reason: 'failed' };
      }
      locating.current = false;
      if (!alive.current) return;
      setNearMe(
        outcome.found
          ? { state: 'on', fix: { latitude: outcome.latitude, longitude: outcome.longitude } }
          : { state: 'off', refusal: outcome.reason },
      );
    })();
  };

  /**
   * **Map on or off.** On, the map opens where `pickerMapOpening` says (domain/pickerMap.ts): the
   * *Near me* fix, else the place the field holds, else (for a centre) the dive's site, else the
   * places the diver has dived — and with none of those it asks for the rough location
   * (`useMapOpening`; the owner's call). The keyboard goes down: the map is what the diver looks
   * at now. Off while asking drops the ask.
   */
  // **Not before the logbook has answered** (review of PR #88): until both reads have, the places
  // and the dives are both `[]`, and the rule would take "nothing to frame" for the truth and ask for
  // the location instead of opening on the places dived. Local reads answer within moments.
  const readsAnswered = catalogue.resolved && divesResolved;
  const toggleMap = () => {
    if (mapOn) {
      closeMap();
      return;
    }
    if (!readsAnswered) return;
    Keyboard.dismiss();
    // A search already typed is what the diver is looking for: the map opens on what it found, as
    // it moves to whenever the search changes. Otherwise the rule, over every place — not only
    // those the search would keep.
    const found = query.trim() === '' ? null : regionFor(mapPlacesFor(query).map((place) => place.point));
    const all = mapPlacesFor('');
    const held = places.find((place) => place.id === selectedId);
    const opening = pickerMapOpening({
      fix,
      selected: held === undefined ? null : pointOf(held),
      anchor: kind === 'center' ? nearSite : null,
      dived: all.filter((place) => place.group === 'dived').map((place) => place.point),
    });
    openMap(found ?? opening, () => all.map((place) => place.point));
  };

  const typed = query.trim();
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
  const wording: PickerWording = {
    siteName: pairedSite === null ? '' : (pairedSite.name ?? unnamedSite()),
    nearRadiusKm: NEAR_ME_RADIUS_KM,
    system: units,
  };

  const items: PickerItem[] = [];
  for (const group of groups) {
    items.push({
      type: 'title',
      key: `title-${group.key}`,
      // Counted while something is typed — except *Near you*, whose heading already states a bound.
      text: formatPickerGroupTitle(group.key, kind, typed === '' || group.key === 'near' ? null : group.rows.length, wording),
    });
    for (const row of group.rows) items.push({ type: 'place', key: `${group.key}-${row.id}`, group: group.key, row });
  }
  // *No centre* is the history list's last answer, so it goes with that list: not while a name is
  // typed (that is a search) and not under Near me (that is a different question).
  if (kind === 'center' && typed === '' && fix === null) {
    items.push({ type: 'title', key: 'title-or', text: t('picker.or') });
    items.push({ type: 'noCenter', key: 'no-center' });
  }
  if (typed !== '') items.push({ type: 'create', key: 'create', name: typed });

  // What stands where rows would be. A failed read is said and the list is still drawn from
  // whatever the read last held (Review Focus 4). "Nothing near" only when the catalogue has
  // answered with rows: an unread table and an empty one are the same `[]`, and a failed read is
  // `resolved` too (db/liveQuery.ts), so a page that could not read it must not also call it empty.
  // And only once the server has answered about this fix: until then the community's rows may be on
  // their way, so the page says it is looking instead. Out of signal the server "answers" at once.
  const notes: string[] = [];
  if (catalogue.error !== undefined) notes.push(catalogueUnreadable());
  if (
    fix !== null &&
    catalogue.resolved &&
    catalogue.error === undefined &&
    !groups.some((group) => group.key === 'near')
  ) {
    const distance = formatDistance(NEAR_ME_RADIUS_KM, units);
    notes.push(
      askingNear
        ? t('picker.lookingNear', { distance })
        : typed === ''
          ? t('picker.nothingNear', { distance })
          : t('picker.nothingNearMatches', { distance, query: typed }),
    );
  }
  // A page with no place to list — a diver with no dives yet, nothing typed, *Near me* off — says
  // that typing is the way in, as the Search screen's empty field does; it opened on a title, a
  // search and a pill otherwise. Not before both reads have answered, so it never stands for a
  // moment over the *Dived here* rows about to arrive. The centre picker's *Or · No centre* is not a
  // place, so the line stands above it there. The list's alone: the map has its own hint.
  const prompt =
    typed === '' && nearMe.state === 'off' && groups.length === 0 && divesResolved && catalogue.resolved
      ? t(kind === 'site' ? 'picker.promptSite' : 'picker.promptCenter')
      : null;
  const listNotes = prompt === null ? notes : [...notes, prompt];

  const selected = request?.selected ?? null;
  const selectedName =
    selected === null ? null : selected.name !== '' ? selected.name : selected.id !== null ? unnamed() : null;

  const pick = (row: PickerRow) => once(() => completePlacePick(token, { id: row.id, name: row.name ?? '' }, 1));
  const pickNoCenter = () => once(() => completePlacePick(token, { id: null, name: '' }, 1));
  const leave = () =>
    once(() => {
      forgetPlacePick(token);
      router.back();
    });
  const create = (name: string) => once(() => router.push(newPlaceHref(kind, token, name)));
  const createAt = (point: MapPoint) => once(() => router.push(newPlaceHref(kind, token, typed, point)));

  const on = nearMe.state === 'on';
  const busy = nearMe.state === 'locating';
  // Near me's refusal, or the map's when it asked for the same fix and was refused — until Near me
  // has found the diver (review of PR #88): the map is on them then, and the sentence would say the
  // opposite of what it shows.
  const refusal =
    nearMe.state === 'off' && nearMe.refusal !== null
      ? roughPositionRefusalSentence(nearMe.refusal)
      : mapOpening.state === 'open' && mapOpening.refusal !== null && fix === null
        ? roughPositionRefusalSentence(mapOpening.refusal)
        : null;

  const renderItem = ({ item }: { item: PickerItem }) => {
    switch (item.type) {
      case 'title':
        return <Text style={styles.pickerGroupTitle}>{item.text}</Text>;
      case 'place':
        return (
          <PlaceRow
            row={item.row}
            name={item.row.name ?? unnamed()}
            meta={formatPickerMeta(item.row, item.group, kind, wording)}
            figure={formatPickerFigure(item.row, item.group, kind, units)}
            distance={item.group === 'near' || item.group === 'nearSite'}
            styles={styles}
            onPress={() => pick(item.row)}
          />
        );
      case 'noCenter':
        return (
          <Pressable
            style={pressedStyle(styles, 'row', styles.pickerRow)}
            onPress={pickNoCenter}
            accessibilityRole="button"
          >
            <View style={styles.pickerRowBody}>
              <Text style={styles.pickerRowName}>{t('picker.noCenter')}</Text>
              <Text style={styles.pickerRowMeta}>{t('picker.noCenterMeta')}</Text>
            </View>
            <Text style={styles.pickerRowDistance}>{NO_FIGURE}</Text>
          </Pressable>
        );
      case 'create':
        return (
          <Pressable style={pressedStyle(styles, 'row', styles.pickerRow)} onPress={() => create(item.name)} accessibilityRole="button">
            <View style={styles.pickerRowBody}>
              <Text style={styles.pickerRowName}>{t('picker.create', { name: item.name })}</Text>
              <Text style={styles.pickerRowMeta}>{formatCreatePlaceMeta(kind, signedIn)}</Text>
            </View>
            <Glyph symbol={CREATE_PLACE_GLYPH} size={16} tint={styles.pickerGlyphMuted.color} />
          </Pressable>
        );
    }
  };

  return (
    // `padding` on iOS and `height` on Android, RN's own pairing: the list ends above the keyboard,
    // which is up from the moment the page opens.
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <Pressable style={pressedStyle(styles, 'dim', styles.pickerBack)} onPress={leave} accessibilityRole="button" accessibilityLabel={t('picker.leave')}>
        <Text style={styles.pickerBackLabel}>{t('back.cancel')}</Text>
      </Pressable>
      <Text style={styles.pickerHeading} accessibilityRole="header">
        {t(kind === 'site' ? 'picker.titleSite' : 'picker.titleCenter')}
      </Text>
      {selectedName !== null && (
        <View style={styles.pickerSelected}>
          <Glyph
            symbol={PICKED_PLACE_GLYPH}
            size={12}
            tint={styles.pickerGlyphMuted.color}
            style={styles.pickerSelectedCheck}
          />
          {/* One `Text`, so the name wraps under *Selected:* rather than beside it — and never clips. */}
          <Text style={styles.pickerSelectedText}>
            <Text style={styles.pickerSelectedLabel}>{t('picker.selected')}</Text> {selectedName}
          </Text>
        </View>
      )}
      <SearchField
        scheme={scheme}
        value={query}
        onChangeText={setQuery}
        placeholder={t(kind === 'site' ? 'picker.searchSites' : 'picker.searchCenters')}
      />
      <View style={styles.pickerPills}>
        <Pressable
          style={styles.pickerNearMe}
          onPress={toggleNearMe}
          accessibilityRole="button"
          accessibilityState={{ selected: on, busy }}
        >
          {/* Held (#5): the bordered pill fills `surface`; switched on, it is inverted and dims. */}
          {(state) => (
            <View style={pressedStyle(styles, on ? 'dim' : 'pill', [styles.pickerNearMePill, on && styles.pickerNearMePillOn])(state)}>
              <Text style={[styles.pickerNearMeLabel, on && styles.pickerNearMeLabelOn]}>
                {busy ? t('picker.locating') : t('picker.nearMe')}
              </Text>
            </View>
          )}
        </Pressable>
        {mapOffered && (
          <Pressable
            style={styles.pickerNearMe}
            onPress={toggleMap}
            accessibilityRole="button"
            accessibilityState={{ selected: mapOn, busy: mapAsking, disabled: !mapOn && !readsAnswered }}
          >
            {(state) => (
              <View
                style={pressedStyle(styles, mapOn ? 'dim' : 'pill', [styles.pickerNearMePill, mapOn && styles.pickerNearMePillOn])(state)}
              >
                <Text style={[styles.pickerNearMeLabel, mapOn && styles.pickerNearMeLabelOn]}>
                  {mapAsking ? t('picker.locating') : t('picker.map')}
                </Text>
              </View>
            )}
          </Pressable>
        )}
      </View>
      {refusal !== null && (
        <View style={styles.pickerNote}>
          <Text style={styles.pickerNoteText}>{refusal}</Text>
        </View>
      )}
      {/* The list's notes stand over the map too (review of PR #88): an unread catalogue leaves
          the map empty, and without the reason a pin would be dropped for a place that is there. */}
      {mapOn &&
        notes.map((note) => (
          <View key={note} style={styles.pickerNote}>
            <Text style={styles.pickerNoteText}>{note}</Text>
          </View>
        ))}
      {mapAsking ? (
        // The map's place while the phone answers: the ground, and nothing drawn on it yet.
        <View style={styles.pickerMap} />
      ) : mapOpening.state === 'open' ? (
        <PickerMap
          kind={kind}
          scheme={scheme}
          places={mapPlaces}
          region={mapOpening.region}
          query={query}
          near={fix}
          wording={wording}
          onUse={pick}
          onCreateAt={createAt}
          bottomInset={screenBottomInset(insets.bottom)}
        />
      ) : (
        <FlatList
          style={styles.pickerList}
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          ListHeaderComponent={
            listNotes.length === 0 ? undefined : (
              <View>
                {listNotes.map((note) => (
                  <View key={note} style={styles.pickerNote}>
                    <Text style={styles.pickerNoteText}>{note}</Text>
                  </View>
                ))}
              </View>
            )
          }
          contentContainerStyle={[styles.pickerListContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
          // `SearchScreen`'s pair: a drag reads, so the keyboard goes; a tap still picks the row
          // rather than being spent putting the keyboard away.
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
        />
      )}
    </KeyboardAvoidingView>
  );
}

/**
 * One place: its name (never truncated), what the diver has done there or where it came from, and
 * trailing either its figure — the deepest dive in ink, a distance muted — or, for the place the
 * field already holds, a check instead.
 */
function PlaceRow({
  row,
  name,
  meta,
  figure,
  distance,
  styles,
  onPress,
}: {
  row: PickerRow;
  name: string;
  meta: string | null;
  figure: string | null;
  distance: boolean;
  styles: Styles;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.pickerRow)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: row.selected }}
    >
      <View style={styles.pickerRowBody}>
        <Text style={styles.pickerRowName}>{name}</Text>
        {meta !== null && <Text style={styles.pickerRowMeta}>{meta}</Text>}
      </View>
      {row.selected ? (
        <Glyph symbol={PICKED_PLACE_GLYPH} size={16} tint={styles.pickerGlyphInk.color} />
      ) : (
        figure !== null && <Text style={distance ? styles.pickerRowDistance : styles.pickerRowFigure}>{figure}</Text>
      )}
    </Pressable>
  );
}

/** A monochrome glyph, through `symbolName` so Android and the browser draw it too. */
function Glyph({
  symbol,
  size,
  tint,
  style,
}: {
  symbol: PlatformSymbol;
  size: number;
  tint: ColorValue | undefined;
  style?: StyleProp<ViewStyle>;
}) {
  return <SymbolView name={symbolName(symbol)} size={size} tintColor={tint} style={style} />;
}

/**
 * The search field at the top of the page: a magnifier, the input — focused on open, so the
 * keyboard is up — and the clear ring once it holds text (`ClearFieldControl`, the form's own).
 * Typed names become new places through *Create*, so it capitalises the first letter only (see the
 * input) and never autocorrects.
 */
function SearchField({
  scheme,
  value,
  onChangeText,
  placeholder,
}: {
  scheme: ColorScheme;
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
}) {
  const styles = makeStyles(scheme);
  const theme = themeFor(scheme);
  return (
    <View style={styles.pickerSearch}>
      <Glyph symbol={PICKER_SEARCH_GLYPH} size={18} tint={styles.pickerGlyphInk.color} />
      <TextInput
        style={styles.pickerSearchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.fgMuted}
        accessibilityLabel={placeholder}
        autoFocus
        // The first letter only (owner's call, PR #35): what is typed here can become a new place's
        // name in a catalogue divers everywhere read, and most languages do not title-case place
        // names — `Kamena vrata`, `Divoká Šárka`. The New place page's *Name* field does the same.
        autoCapitalize="sentences"
        autoCorrect={false}
        returnKeyType="search"
      />
      {value !== '' && (
        <ClearFieldControl accessibilityLabel={t('picker.clearSearch')} onPress={() => onChangeText('')} scheme={scheme} />
      )}
    </View>
  );
}
