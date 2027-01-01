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
  useWindowDimensions,
  type ColorValue,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { ClearFieldControl } from '../components/ClearFieldControl';
import { OutlinePill } from '../components/OutlinePill';
import { PickerNearRow } from '../components/picker/PickerNearRow';
import { PlaceCardOverlay } from '../components/picker/PlaceCardOverlay';
import { PlaceRow } from '../components/place/PlaceRow';
import { symbolName, type PlatformSymbol } from '../components/symbolName';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { searchCenters, searchCentersNear } from '../cloud/searchCenters';
import { searchSites, searchSitesNear } from '../cloud/searchSites';
import { type Cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { applyPulledDiveCenters, applyPulledDiveSites } from '../db/catalogue';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useDiveSiteRead } from '../db/useDiveSite';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { todayCalendarDate } from '../domain/datetime';
import { catalogueUnreadable } from '../domain/logbook';
import { pointOf, type MapPoint } from '../domain/mapSites';
import { foldedRegionNames as foldedRegionNamesOf } from '../domain/regions';
import {
  NEAR_ME_RADIUS_KM,
  NO_REGION_NAMES,
  pickerGroups,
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
  formatPickerSelected,
  unnamedCenter,
  unnamedSite,
  type PickerWording,
} from '../format/display';
import { useCatalogueSupplement, useNearbySupplement } from '../hooks/useCatalogueSupplement';
import { usePickerLocation, type PickerLocation } from '../hooks/usePickerLocation';
import { t, useT } from '../i18n';
import { backToDives } from '../navigation/leaveScreen';
import {
  clearPlacePick,
  completePlacePick,
  firstParam,
  forgetPlacePick,
  placePickRequest,
  type PlacePickRequest,
} from '../navigation/placePick';
import { pressedStyle } from '../theme/pressed';
import { themeFor, resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/** The page's four glyphs, monochrome, through `symbolName` like every other in the app. Exported
 * so `symbolName.test.tsx` can pin their Android and web names. (The row that asks draws its own,
 * `PickerNearRow`'s.) */
export const PICKER_SEARCH_GLYPH: PlatformSymbol = { ios: 'magnifyingglass', android: 'search' };
export const PICKED_PLACE_GLYPH: PlatformSymbol = { ios: 'checkmark', android: 'check' };
export const CREATE_PLACE_GLYPH: PlatformSymbol = { ios: 'plus', android: 'add' };
export const MAP_ROW_GLYPH: PlatformSymbol = { ios: 'map', android: 'map' };

/**
 * Near you's server question, at module scope with its radius bound. `useNearbySupplement` has no
 * delay and re-runs whenever its function arguments change identity, so an inline lambda here
 * would ask the server on every render.
 */
const NEAR_ME_RADIUS_M = NEAR_ME_RADIUS_KM * 1000;
const searchSitesNearMe = (cloud: Cloud, point: MapPoint) => searchSitesNear(cloud, point, NEAR_ME_RADIUS_M);
const searchCentersNearMe = (cloud: Cloud, point: MapPoint) => searchCentersNear(cloud, point, NEAR_ME_RADIUS_M);

/**
 * The create page for `kind`, carrying the form's token and the typed name — `/site/new` or
 * `/center/new`, which complete the same request two screens up. Checked by typed routes.
 */
function newPlaceHref(kind: PlaceKind, token: string, name: string): Href {
  return { pathname: kind === 'site' ? '/site/new' : '/center/new', params: { token, name } };
}

/**
 * The map page for `kind` (#161), carrying the form's token: `/pick/site/map` or
 * `/pick/center/map`, where a mark's card completes the same request. *Show on map ›* on a place's
 * card adds the place as `chosen`, and the map opens on it with its card up. Checked by typed routes.
 */
function mapPageHref(kind: PlaceKind, token: string, chosen?: string): Href {
  return {
    pathname: kind === 'site' ? '/pick/site/map' : '/pick/center/map',
    params: chosen === undefined ? { token } : { token, chosen },
  };
}

/**
 * How many screens a pick from this list closes: itself (#161's `depth`). What it pushes for the same
 * pick stands one deeper and closes one more, so its *Use this site* takes this page with it.
 */
const PICKER_DEPTH = 1;

/**
 * The window's height, counted in the diver's own text size, that the *Selected* card needs to stand
 * over the search. The keyboard is up from the moment the page opens, and in less than this a card
 * with a long name left the search under it (an iPhone SE at an accessibility text size), so there the
 * card is the list's first thing instead.
 *
 * **Not in a browser**, where the window's height is what the keyboard leaves of it: the card would
 * change places as the keyboard opened, under the finger that opened it. A browser brings a focused
 * field into view by itself.
 */
const CARD_OVER_SEARCH_HEIGHT = 560;

/**
 * A place's own page, opened from its card (#161) with the form's token as `pick`, so the page offers
 * *Use this site* / *Use this centre* in its footer, and one screen deeper than this list (`depth`),
 * so that pick closes the list as well. Checked by typed routes.
 */
function placePageHref(kind: PlaceKind, id: string, token: string): Href {
  return {
    pathname: kind === 'site' ? '/site/[id]' : '/center/[id]',
    params: { id, pick: token, depth: String(PICKER_DEPTH + 1) },
  };
}

/**
 * One line of the list: *Choose on the map*, the row that asks, a sentence, a group's header, a
 * place, *Show all N*, or *Create "…"*.
 */
type PickerItem =
  | { type: 'mapRow'; key: string }
  | { type: 'nearRow'; key: string; location: PickerLocation }
  | { type: 'note'; key: string; text: string }
  | { type: 'title'; key: string; text: string }
  | { type: 'place'; key: string; group: PickerGroupKey; row: PickerRow }
  | { type: 'showAll'; key: string; count: number }
  | { type: 'create'; key: string; name: string };

/**
 * **Choose a site / Choose a centre** (`/pick/site`, `/pick/center`; issue #19) — the page the dive
 * form's *Site* and *Centre* rows push, and the one way a place reaches a dive: picked from a place's
 * card on the list, from the map page, or created through the *Create "…"* row. The site-picker
 * design's *The picker page* is the description this follows, and #161's spec what changed in it.
 *
 * ── The list is `pickerGroups`', the page decides nothing about it ─────────────────────────
 *
 * Which rows, under which heading, in what order, which one is checked — all of that is
 * `domain/placePicker.ts`, run over the device's catalogue (live, so a row the supplement or the
 * create page writes appears as it lands) and the diver's dives, less the one being edited. The
 * call is memoised here on its inputs, and the dives it is handed stay the same array until the
 * logbook changes, which is what lets it sort the logbook once and reuse that while the diver
 * types (#36). What this page owns is the wording (`format/display.ts`), the ways off it, and the
 * lines round the groups: *Choose on the map* first, the near slot's sentence or the row that asks,
 * and *Show all N* under Near you.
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
 * ── A tap on a place opens its card; the card picks (#161) ────────────────────────────────
 *
 * Every place row, the checked one included, opens the place's card over the dimmed list
 * (`PlaceCardOverlay`): its line, its description, *See its page ›*, *Show on map ›* when it has a
 * position, and *Use this site* / *Use this centre*. This page alone departs from #5's *a list picks
 * on every row*, on purpose: two places with similar names could not be told apart before one of
 * them was on the dive, and a look costs a second tap. The rows that are not places — *Create*,
 * *Choose on the map*, the row that asks and *Show all N* — keep their own acts.
 *
 * ── The ways off, and the form hears about two ──────────────────────────────────────────────
 *
 * A pick (the card's *Use*) completes the form's request through `navigation/placePick.ts`,
 * which hands the form the place and closes this page. *Clear* on the *Selected* card is the
 * request's other answer (#156): it empties the form's field and closes this page the same way.
 * `‹ Cancel` and swipe-back forget the request and leave the form as it was. *Create* pushes the
 * create page with the same token and the typed name, *Choose on the map* the map page with the same
 * token, and the card's *See its page* and *Show on map* the place's page and the map page opened on
 * it; each of those completes the request itself, closing what was pushed with this page (`depth`). A
 * token the registry no longer knows (a JS reload under an open page) costs only the *Selected* card
 * and the centre picker's *Near [site]*: the list, the search and *Create* work, and a pick simply
 * closes the page.
 *
 * ── The page never asks where the diver is by itself (#161, §0.6) ───────────────────────────
 *
 * With nothing typed, places near the diver lead the list — but only when Ponor may already know
 * where they are. `usePickerLocation` reads the standing permission, which cannot raise the system
 * sheet: granted, it takes a fix and the slot under *Choose on the map* is Near you (its heading over
 * *Looking for places…* until the fix and the server have answered); not granted, the slot holds the
 * row that asks (`PickerNearRow`), and only its press can raise the sheet. iOS shows that sheet once
 * ever, so a sheet raised by the page merely opening would be one the diver never chose. A refusal
 * that answers a press moves the row to the end of the list, and one known at open stands there from
 * the first frame. Its press opens Settings where a switch is off, and asks again where the fix only
 * failed, or in a browser, which has no Settings page to open. So a refusal neither blocks the places
 * the diver came for nor leaves a control that does nothing. The fix sorts a 50 km list for as long
 * as the page is open and is stored nowhere. The centre picker beside a positioned site reads
 * nothing at all: the site's neighbourhood answers *where* better than the diver's position does.
 * Nor does it read anything before that site has answered, since it may turn out to be that page.
 * Typing sets all of it aside — a typed list is never steered by where the diver is now.
 *
 * ── Before the whole catalogue has been here once (#106) ───────────────────────────────────
 *
 * A new device holds no places until its first download is in. Until then the page does not say that
 * nothing is near, and over the rows it says what the Map says (#158): that the download runs, or that it
 * failed, with *Try again* (`CatalogueDownloadNotice`). It stays over a typed name too, because *Create* is
 * the only row there then, and the place may exist and only not be here yet.
 */
export default function PlacePickerScreen({ kind }: { kind: PlaceKind }) {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = firstParam(params.token) ?? '';
  // Read once: completing the request forgets it, and the page should not lose its *Selected*
  // card in the moment between the pick and the page closing.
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
      siteRead
      foldedRegionNames={foldedRegionNames}
    />
  );
}

/**
 * The centre page's reads: the centres table, and the dive's one site by id for *Near [site]* (#36).
 * **Whether that site has answered** goes down with it (`useDiveSiteRead`, which tells *not read yet*
 * from *not there*, as the centre's map page reads it): its row lands on its own, on the web after
 * the centres' at times, and until it has, the page cannot know whether it is the one that reads
 * nothing of where the diver is. A dive with no site has nothing to wait for.
 */
function CentrePicker({ token, request }: PickerSource) {
  const { centers, resolved, error } = useDiveCenters();
  const siteId = request?.dive.siteId ?? null;
  const pairedSite = useDiveSiteRead(siteId);
  return (
    <PickerPage
      kind="center"
      token={token}
      request={request}
      places={centers}
      catalogue={{ resolved, error }}
      pairedSite={pairedSite.site}
      siteRead={siteId === null || pairedSite.resolved}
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
  /** Whether `pairedSite` has answered: always, on the site page and for a dive with no site. */
  siteRead: boolean;
  /** Each region's folded name by its id, for search (#93); `NO_REGION_NAMES` on the centre page. */
  foldedRegionNames: ReadonlyMap<string, string>;
}

function PickerPage({ kind, token, request, places, catalogue, pairedSite, siteRead, foldedRegionNames }: PickerPageProps) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const cardInList = Platform.OS !== 'web' && height / fontScale < CARD_OVER_SEARCH_HEIGHT;
  const units = useUnitSystem();
  const { dives, resolved: divesResolved } = useDives();
  const { session } = useAuthSession();
  const download = useCatalogueDownload();
  // A table that could not be read is not made readable by a download: its own sentence is the one to say.
  const downloadFailed = catalogue.error === undefined && download === 'failed';
  const [query, setQuery] = useState('');
  // *Show all N* pressed: Near you lists every place within 50 km for as long as the page is open.
  const [showAllNear, setShowAllNear] = useState(false);
  // The place whose card stands over the list (#161), with the group its row was under, which its
  // line is worded from. Held as it was tapped, so the card does not change under the diver's thumb
  // while a live read lands behind it.
  const [card, setCard] = useState<{ row: PickerRow; group: PickerGroupKey } | null>(null);
  // Steady, so the card's Back and Esc listeners keep their place while it is open (`useDismiss`).
  const closeCard = useCallback(() => setCard(null), []);

  // The centre picker's *Near [site]*: the site the dive is paired to, when it has a position.
  const nearSite = useMemo(() => (pairedSite === null ? null : pointOf(pairedSite)), [pairedSite]);

  // **Where the diver is**, for every page but the centre picker beside a positioned site
  // (`usePickerLocation`; the page comment says why). **The centre picker reads it only once the
  // dive's site has answered without a position**: until then it may be that page, and a fix taken
  // meanwhile would reach the server, and a *Near you* heading drawn meanwhile would go again under
  // the thumb. A site that lands only later, after a read that found none, sets aside whatever the
  // hook had answered by then.
  const locationActive = kind === 'site' || (siteRead && nearSite === null);
  const { location, ask, openSettings, recheck } = usePickerLocation(locationActive);
  const slot = locationActive ? location : null;
  const fix = slot?.state === 'on' ? slot.fix : null;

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

  // **The dive under edit is not history**, the form's rule (DiveFormScreen.tsx's `history`)
  // carried here. A diver who paired a dive with the wrong site, their only dive there, and opens
  // it to put that right would otherwise find the wrong site under *Dived here*, counted from the
  // very pairing they are undoing. The *Selected* card already shows what the dive holds now.
  const editingId = request?.dive.diveId ?? null;
  const history = useMemo(
    () => (editingId === null ? dives : dives.filter((d) => d.id !== editingId)),
    [dives, editingId],
  );

  const signedIn = session !== null;
  const userId = session?.user.id ?? null;
  const selectedId = request?.selected?.id ?? null;
  // The value as it reads: it decides the marked row only when it has no id (`selectedName`).
  const selectedSpelling = request?.selected?.name ?? null;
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
        selectedName: selectedSpelling,
        near: fix,
        showAllNear,
        nearSite,
        viewer: { signedIn, userId },
        today,
        foldedRegionNames,
      }),
    [kind, places, history, query, selectedId, selectedSpelling, fix, showAllNear, nearSite, signedIn, userId, today, foldedRegionNames],
  );

  // Leaving by swipe-back forgets the request exactly as `‹ Cancel` does, so the registry does not
  // keep a closed page's request.
  useEffect(
    () => () => {
      forgetPlacePick(token);
    },
    [token],
  );

  // **The first way off the page wins.** A second completion is already nothing — the registry
  // settles a token once (`navigation/placePick.ts`) — but the other ways off are plain navigation
  // and are not: `‹ Cancel` landing while a pick's dismiss is under way would `back()` past the
  // form, a pick landing while *Create* is pushing would dismiss the create page and leave this one
  // standing on a settled token, and a second *Create* would stack two create pages. So a pick,
  // *Clear*, `‹ Cancel`, *Create*, *Choose on the map* and the card's *See its page* and *Show on map* each
  // claim this before acting and do nothing once it is claimed. Every push is a way off that can
  // come back — `‹ Back` on the page it opened returns here with the query, and any card, as they
  // were — so the claim is released whenever the page is focused again. The location is read again
  // then too (`recheck`): the map page may have asked and been allowed, and a browser that allows it
  // for one visit tells nobody (review of PR #204).
  const leaving = useRef(false);
  useFocusEffect(
    useCallback(() => {
      leaving.current = false;
      recheck();
    }, [recheck]),
  );
  const once = (go: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    go();
  };

  const typed = query.trim();
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
  const wording: PickerWording = {
    siteName: pairedSite === null ? '' : (pairedSite.name ?? unnamedSite()),
    nearRadiusKm: NEAR_ME_RADIUS_KM,
    system: units,
  };
  const distance = formatDistance(NEAR_ME_RADIUS_KM, units);

  // **The list, top to bottom** (the spec's section 1). With nothing typed: *Choose on the map*,
  // then the near slot, then the groups, then the row that asks if a no has moved it to the end.
  // Typed: the groups and *Create* alone — the map row and the near slot are for browsing.
  const items: PickerItem[] = [];
  const nearTitle = (): PickerItem => ({
    type: 'title',
    key: 'title-near',
    text: formatPickerGroupTitle('near', kind, null, wording),
  });
  if (typed === '') {
    items.push({ type: 'mapRow', key: 'map' });
    const nearListed = groups.some((group) => group.key === 'near');
    switch (slot?.state) {
      case 'locating':
        // Granted, the fix not here yet: the heading over the line its rows will replace, in one step.
        items.push(nearTitle(), { type: 'note', key: 'near-note', text: t('picker.lookingNear', { distance }) });
        break;
      case 'on':
        // A fix, and nothing near on the phone. *Nothing within 50 km* only once the catalogue's read
        // and the server's answer about this fix are both in: until then the community's rows may be
        // on their way, so the page says it is looking. Out of signal the server "answers" at once.
        // A failed read is `resolved` too (db/liveQuery.ts) and holds `[]` like an empty table, so
        // over a table it could not read the slot says nothing at all — the unreadable sentence
        // above the list says why.
        // Nor after a first download that failed, once the server has nothing to add (#106): the phone holds
        // no places, which says nothing about what is near. The card above the list says why.
        if (nearListed || catalogue.error !== undefined || (downloadFailed && !askingNear)) break;
        items.push(nearTitle(), {
          type: 'note',
          key: 'near-note',
          text:
            askingNear || !catalogue.resolved || download !== 'done'
              ? t('picker.lookingNear', { distance })
              : t('picker.nothingNear', { distance }),
        });
        break;
      case 'ask':
        items.push({ type: 'nearRow', key: 'near-ask', location: slot });
        break;
      case 'asking':
      case 'refused':
        // A fix that did not come in time keeps the slot, so nothing below it moves; a no answered
        // to a press, or known at open, stands at the end instead. While the phone answers, the row
        // stays where it was pressed, its ring turning there (#153).
        if (slot.at === 'slot') items.push({ type: 'nearRow', key: 'near-ask', location: slot });
        break;
      case 'reading':
      case undefined:
        break;
    }
  }
  for (const group of groups) {
    items.push({
      type: 'title',
      key: `title-${group.key}`,
      // Counted while something is typed — except *Near you*, whose heading already states a bound.
      text: formatPickerGroupTitle(group.key, kind, typed === '' || group.key === 'near' ? null : group.rows.length, wording),
    });
    for (const row of group.rows) items.push({ type: 'place', key: `${group.key}-${row.id}`, group: group.key, row });
    if (group.allCount !== undefined) items.push({ type: 'showAll', key: 'show-all', count: group.allCount });
  }
  if (typed !== '') items.push({ type: 'create', key: 'create', name: typed });
  else if ((slot?.state === 'refused' || slot?.state === 'asking') && slot.at === 'end') {
    items.push({ type: 'nearRow', key: 'near-ask', location: slot });
  }

  // What stands above the rows. A failed read is said and the list is still drawn from whatever
  // the read last held (Review Focus 4).
  const notes: string[] = [];
  if (catalogue.error !== undefined) notes.push(catalogueUnreadable());
  // The first download is still on its way (#106), so every list here is part of one, a typed one too.
  else if (download === 'running') notes.push(t('map.downloading'));
  // A page with no place to list — a diver with no dives yet, nothing typed, Near you not theirs —
  // says that typing is the way in, as the Search screen's empty field does, once the first download is done:
  // before that the page says why it has none (#106). The row that asks is
  // not a place, so it does not count. Not before the reads have answered — the logbook, the
  // catalogue, the permission and, on the centre page, the dive's site — so it never stands for a
  // moment over rows about to arrive; and not while Near you holds the slot, whose heading already
  // says what is there.
  const nearOwnsSlot = slot?.state === 'reading' || slot?.state === 'locating' || slot?.state === 'on';
  if (typed === '' && groups.length === 0 && divesResolved && catalogue.resolved && download === 'done' && siteRead && !nearOwnsSlot) {
    notes.push(t(kind === 'site' ? 'picker.promptSite' : 'picker.promptCenter'));
  }

  const selected = request?.selected ?? null;
  const selectedName =
    selected === null ? null : selected.name !== '' ? selected.name : selected.id !== null ? unnamed() : null;
  // Its catalogue row, for where it lives. A place this device does not hold still has its name.
  const held = selectedId === null ? null : (places.find((place) => place.id === selectedId) ?? null);

  // A tap on a place opens its card rather than picking it (#161): the keyboard, up since the page
  // opened, goes, so the card and the list above it are in view. Closing the card leaves it down —
  // the diver came to look, not to type.
  const openCard = (row: PickerRow, group: PickerGroupKey) => {
    Keyboard.dismiss();
    setCard({ row, group });
  };
  // The card's *Use this site*. With no request there is no form waiting (`placePick.ts`), so a pick
  // only leaves, as *‹ Cancel* does.
  const pick = (row: PickerRow) =>
    once(() => {
      if (request === null) backToDives();
      else completePlacePick(token, { id: row.id, name: row.name ?? '' }, PICKER_DEPTH);
    });
  // The *Selected* card holds the field's place, and its *Clear* empties the field (#156). It is
  // drawn only for a request that holds one, so there is always a form to tell.
  const clear = () => once(() => clearPlacePick(token, PICKER_DEPTH));
  const leave = () =>
    once(() => {
      forgetPlacePick(token);
      backToDives();
    });
  const create = (name: string) => once(() => router.push(newPlaceHref(kind, token, name)));
  const openMap = () => once(() => router.push(mapPageHref(kind, token)));
  const openPage = (row: PickerRow) => once(() => router.push(placePageHref(kind, row.id, token)));
  const openMapAt = (row: PickerRow) => once(() => router.push(mapPageHref(kind, token, row.id)));

  const selectedCard =
    selectedName === null ? null : (
      <View style={[styles.pickerSelected, cardInList && styles.pickerSelectedInList]}>
        <View style={styles.pickerSelectedBody}>
          <Text style={styles.pickerSelectedName}>{selectedName}</Text>
          <Text style={styles.pickerSelectedMeta}>{formatPickerSelected(held, signedIn)}</Text>
        </View>
        <OutlinePill
          label={t('picker.clear')}
          announce={t(kind === 'site' ? 'picker.clearSite' : 'picker.clearCenter')}
          onPress={clear}
          scheme={scheme}
        />
      </View>
    );
  // In the list it gives way to what is typed: there is room for the results or for it, not both.
  const listCard = cardInList && typed === '' ? selectedCard : null;

  const renderItem = ({ item }: { item: PickerItem }) => {
    switch (item.type) {
      case 'mapRow':
        return (
          <Pressable style={pressedStyle(styles, 'row', styles.pickerActionRowShort)} onPress={openMap} accessibilityRole="button">
            <View style={styles.pickerRowBody}>
              <Text style={styles.pickerRowName}>{t('picker.mapRow')}</Text>
            </View>
            <Glyph symbol={MAP_ROW_GLYPH} size={16} tint={styles.pickerGlyphMuted.color} />
          </Pressable>
        );
      case 'nearRow':
        return (
          <PickerNearRow location={item.location} onAsk={ask} onOpenSettings={openSettings} styles={styles} scheme={scheme} />
        );
      case 'note':
        return (
          <View style={styles.pickerNote}>
            <Text style={styles.pickerNoteText}>{item.text}</Text>
          </View>
        );
      case 'title':
        return <Text style={styles.pickerGroupTitle}>{item.text}</Text>;
      case 'place':
        return (
          <PlaceRow
            name={item.row.name ?? unnamed()}
            meta={formatPickerMeta(item.row, item.group, kind, wording)}
            end={rowEnd(item.row, formatPickerFigure(item.row, item.group, kind, units), item.group === 'near' || item.group === 'nearSite', styles)}
            selected={item.row.selected}
            styles={styles}
            onPress={() => openCard(item.row, item.group)}
          />
        );
      case 'showAll':
        return (
          <Pressable
            style={pressedStyle(styles, 'row', styles.pickerActionRowShort)}
            onPress={() => setShowAllNear(true)}
            accessibilityRole="button"
          >
            <View style={styles.pickerRowBody}>
              <Text style={styles.pickerRowMeta}>{t('picker.showAll', { count: item.count })}</Text>
            </View>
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
      {selectedCard !== null && !cardInList && <View style={styles.pageColumn}>{selectedCard}</View>}
      <View style={styles.pageColumn}>
        <SearchField
          scheme={scheme}
          value={query}
          onChangeText={setQuery}
          placeholder={t(kind === 'site' ? 'picker.searchSites' : 'picker.searchCenters')}
        />
      </View>
      <FlatList
        // A list of its own for every word (#260), as on the search page and for its reason (`SearchScreen`):
        // handed fewer rows after a scroll it opens at their end, and in a browser that jump is a scroll, which
        // dismisses the keyboard and takes the letters typed next with it.
        key={typed}
        style={styles.pickerList}
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={
          notes.length === 0 && listCard === null && !downloadFailed ? undefined : (
            <View>
              {listCard}
              {downloadFailed && <CatalogueDownloadNotice scheme={scheme} leading />}
              {notes.map((note) => (
                <View key={note} style={styles.pickerNote}>
                  <Text style={styles.pickerNoteText}>{note}</Text>
                </View>
              ))}
            </View>
          )
        }
        contentContainerStyle={[styles.pickerListContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
        // `SearchScreen`'s pair: a drag reads, so the keyboard goes; a tap still reaches the row
        // rather than being spent putting the keyboard away (a place's card puts it away itself).
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />
      {card !== null && (
        <PlaceCardOverlay
          scheme={scheme}
          name={card.row.name ?? unnamed()}
          meta={formatPickerMeta(card.row, card.group, kind, wording)}
          description={card.row.description}
          actionLabel={t(kind === 'site' ? 'site.useThisSite' : 'picker.useThisCenter')}
          onUse={() => pick(card.row)}
          onPage={() => openPage(card.row)}
          // A map opened on a place with no position would open on nothing.
          onMap={card.row.point === null ? undefined : () => openMapAt(card.row)}
          onClose={closeCard}
          bottomInset={insets.bottom}
        />
      )}
    </KeyboardAvoidingView>
  );
}

/**
 * What a place's row ends in: its figure — the deepest dive in ink, a distance muted — or, for the
 * place the field already holds, a check instead.
 */
function rowEnd(row: PickerRow, figure: string | null, distance: boolean, styles: Styles) {
  if (row.selected) return <Glyph symbol={PICKED_PLACE_GLYPH} size={16} tint={styles.pickerGlyphInk.color} />;
  return figure === null ? null : <Text style={distance ? styles.pickerRowDistance : styles.pickerRowFigure}>{figure}</Text>;
}

/** A monochrome glyph, through `symbolName` so Android and the browser draw it too. */
function Glyph({
  symbol,
  size,
  tint,
}: {
  symbol: PlatformSymbol;
  size: number;
  tint: ColorValue | undefined;
}) {
  return <SymbolView name={symbolName(symbol)} size={size} tintColor={tint} />;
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
  const styles = useStyles(scheme);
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
