import { useCallback, useMemo, useRef, useState } from 'react';
import { router, useFocusEffect, type Href } from 'expo-router';
import {
  FlatList,
  Pressable,
  Text,
  View,
  useColorScheme,
  type LayoutRectangle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { MapLayersSheet, type LayerRow } from '../components/MapLayersSheet';
import {
  DiveMap,
  MapKindGlyph,
  MAP_MARK_KINDS,
  type DiveMapHandle,
  type MapMark,
  type MapMarkKind,
  type MapMarkRef,
} from '../components/DiveMap';
import { DiveRow } from '../components/DiveRow';
import { locateAction } from '../components/locateAction';
import { PlaceSheet } from '../components/PlaceSheet';
import { RowMark } from '../components/RowMark';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { useDives } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveSites } from '../db/useDiveSites';
import { saveMapLayers, useMapLayers } from '../db/useMapLayers';
import { useUnitSystem } from '../db/useUnitSystem';
import { logbookStats } from '../domain/logbookStats';
import { aroundRegion, centredOn } from '../domain/mapOpening';
import {
  groupDivesByPlace,
  refitRegion,
  sitesWithoutYourMark,
  waterTempRange,
  withPoints,
  type MapPoint,
  type MapRegion,
  type MapSite,
} from '../domain/mapSites';
import {
  focusRegion,
  focusTarget,
  type FocusMarkKind,
  type FocusTarget,
  type MapFocus,
  type MapFocusKind,
} from '../domain/mapFocus';
import { type PlaceKind } from '../domain/placePicker';
import { catalogueSiteIdentity } from '../domain/siteIdentity';
import { type Dive, type DiveCenter, type DiveSite } from '../domain/types';
import { useWindowLayout } from '../hooks/useWideLayout';
import { activeLanguage, t, useT, type TranslationKey } from '../i18n';
import {
  diveSiteLabel,
  formatCenterCount,
  formatCenterGlance,
  formatCenterMarkLabel,
  formatDiveCount,
  formatDiveMarkLabel,
  formatMapSummary,
  formatSiteCount,
  formatSiteGlance,
  formatSiteMarkLabel,
  formatSiteSummary,
  unnamedCenter,
  unnamedSite,
} from '../format/display';
import { roughPositionRefusalSentence } from '../format/positionRefusal';
import { useLocate } from '../hooks/useLocate';
import { useMapCamera } from '../hooks/useMapCamera';
import { useOpeningView, useReachingView } from '../hooks/useOpeningView';
import { leaveTo } from '../navigation/leaveScreen';
import { mapFocusOrigin } from '../navigation/mapFocusLink';
import { useLogDive } from '../navigation/useLogDive';
import { freshRoughPosition } from '../platform/location';
import { openInMaps } from '../platform/mapsLink';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { MAP_CARD_INSET, makeStyles, screenTopInset, sheetBottomInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/**
 * ── §3's layers are a FILTER, not a mode (owner's call, M3e, reversing M3c) ────────────────
 *
 * §3 now says it in as many words: *"Any combination shows at once — dives alone, or dives with
 * the sites and centres around them — because the question a diver actually has on a map is what
 * is near here, and a mode can only ever answer one third of it at a time."*
 *
 * **What the control switches is exactly what `components/DiveMap.tsx` can draw**, and this file
 * takes that list (`MAP_MARK_KINDS`) rather than keeping a second one (§4.1's "derive, or tie at
 * compile time") — a `MAP_LAYERS` of its own lived here until M3e and was the same three strings
 * twice. A fourth kind of mark now appears in the filter on its own and cannot appear in one and
 * not the other.
 *
 * **M3c's measurements are not overturned by the reversal; they are the constraint on it**, and
 * they are kept where they bind rather than summarised here: `DiveMap.tsx` carries what a mark
 * may look like now that plain shape has been tried and failed, and `format/display.ts` carries
 * the summary line that a mode's version could not write. What this file keeps of M3c is the one
 * sentence that survived intact — a shop is not a place you get into the water — and it is now
 * carried by the mark's own glyph rather than by never drawing the two together.
 *
 * **What the reversal cost, stated because M3c's argument for modes was that they cost nothing:**
 * a centre's mark needs a symbol inside it, a site a diver has dived would be drawn twice at one
 * coordinate if nothing stopped it (`sitesWithoutYourMark`, domain/mapSites.ts), and a tap meant
 * two things depending on which mark it landed on. The first two are paid here. The third was a rule
 * from M3f until #158 (*a catalogue row goes to its page, your own dives open a sheet*) and is gone:
 * **every mark opens a sheet, and the sheet leads to the page** (`components/PlaceSheet.tsx`).
 */

/**
 * **The filter button's glyph** (issue #113): the platforms' own filter symbol, where the canvas
 * draws its funnel. Exported for `symbolName.test.tsx`, which checks the Android half against a
 * real Material name.
 */
export const MAP_FILTER_GLYPH = { ios: 'line.3.horizontal.decrease', android: 'filter_list' } as const;

/** What each kind is called in the sheet of what the map shows (issue #113). */
const KIND_NAME: Record<MapMarkKind, TranslationKey> = {
  mine: 'map.kindMine',
  community: 'map.kindCommunity',
  centers: 'map.kindCenters',
};

/** How many of a kind there are, as the sheet's phrase under its name. */
const KIND_COUNT: Record<MapMarkKind, (count: number) => string> = {
  mine: formatDiveCount,
  community: formatSiteCount,
  centers: formatCenterCount,
};

/**
 * **What each row of the sheet says it will do, in both of its states** (§0.6).
 *
 * A switch's label has always named *what pressing it does* rather than what is showing — since
 * M3e in the capsule, since #113 in the sheet — and pressing it does one of two things, so the
 * label has two spellings and the one on offer is the one the press will carry out. The *state* is
 * reported twice over, in the two channels §0.1 leaves: the row is outlined in ink while its kind is
 * on (`mapLayerRowOutlined`, theme/styles.ts) and `accessibilityState.selected` says so to a screen
 * reader.
 *
 * Keyed by the kind, so a fourth kind is one entry here and a missing one does not compile.
 */
const KIND_SWITCH: Record<MapMarkKind, { show: TranslationKey; hide: TranslationKey }> = {
  mine: { show: 'map.showMine', hide: 'map.hideMine' },
  community: { show: 'map.showCommunity', hide: 'map.hideCommunity' },
  centers: { show: 'map.showCenters', hide: 'map.hideCenters' },
};

/**
 * What a catalogue site is called on this screen — its name, or `unnamedSite` when it has
 * none.
 *
 * **A deliberate near-duplicate of `diveSiteLabel`, and §4.1 requires it to say so.** That
 * function answers "what is this DIVE called" and reads a dive's site-then-centre pair; this
 * one answers "what is this catalogue ROW called" and has only a name to read — a site has no
 * centre to fall back to. What they share is the words for having neither, which is why
 * `unnamedSite` is imported rather than typed here: a mark a screen reader announces as
 * nothing is worse than one it announces as unnamed, and it must be the same "nothing" the
 * dive list already uses. §5 asks a new site only for a name, so this is an edge rather than
 * the norm — but `dive_sites.name` is nullable in both databases (§6, so §7's one-transaction
 * push can never reject a diver's whole sync over one row) and a null can therefore arrive.
 */
function siteLabel(site: Pick<DiveSite, 'name'>): string {
  return site.name ?? unnamedSite();
}

/** The same for a catalogue **centre**, in that noun's own words (M3c). Two constants rather
 * than one "Unnamed" plus a noun, for the reason `unnamedCenter` records: §0.5's Czech declines
 * both nouns, so they are two strings to translate rather than one string and a grammar rule. */
function centreLabel(centre: Pick<DiveCenter, 'name'>): string {
  return centre.name ?? unnamedCenter();
}

/**
 * **What the map shows for a diver who has never chosen: everything** (issue #158, the owner's pick 1 B).
 *
 * Until #158 it opened on the diver's own dives alone, which for somebody with none was a sentence in
 * place of a map, over a device that held the whole catalogue. What they switch off stays off
 * (`useMapLayers`); a stored word this build cannot draw is dropped.
 */
function kindsFrom(stored: readonly string[] | null, focus: MapFocusKind | undefined): readonly MapMarkKind[] {
  const needed = focus === undefined ? [] : FOCUS_SHOWS[focus];
  return MAP_MARK_KINDS.filter((kind) => stored === null || stored.includes(kind) || needed.includes(kind));
}

/**
 * **What a focused map switches on so that its place is drawn** (issue #21; §3: the layers are a
 * filter, and focusing on a mark that is not drawn would look broken).
 *
 * Keyed by what the map is pointed at rather than by the mark it resolves to, because the layers
 * are decided on the first render and the mark is only known once the reads answer. That costs
 * nothing for a dive or a centre, whose mark is always of one kind. **A site is either kind** —
 * the diver's own place where they have dived it, the community's dot where they have not
 * (`focusTarget`, domain/mapFocus.ts) — so both are switched on, and whichever of the two is the
 * site is drawn.
 *
 * **Each entry lists exactly the kinds that focus's mark can be**, so its place is drawn whatever the
 * diver has switched off on the tab (#27's first review, #158).
 */
const FOCUS_SHOWS: Record<MapFocusKind, readonly MapMarkKind[]> = {
  dive: ['mine'],
  site: ['mine', 'community'],
  center: ['centers'],
};

/**
 * The selection a focused map starts with: "the focus's own mark, once the reads have found it".
 * A value of its own rather than the mark itself, because the mark is not known on the first
 * render — and once the diver presses a mark, closes the sheet or switches a layer, `selected`
 * holds what they chose and this is gone for good.
 */
const FOCUSED = 'focused';

/** What a focused place is called — on the Directions pill, and to the maps app it opens. Each
 * record's own label rule, so a focus is named exactly as its page and its mark name it. */
function focusLabel(target: FocusTarget): string {
  if (target.kind === 'dive') return diveSiteLabel(target.dive);
  if (target.kind === 'site') return siteLabel(target.site);
  return centreLabel(target.center);
}

/**
 * A catalogue kind's marks: one per row that has a position, named by its own table's label rule
 * and carrying no count.
 *
 * **Generic over the row, on `withPoints`' own reasoning** (domain/mapSites.ts): `dive_sites` and
 * `dive_centers` are the same shape under two names, and "a catalogue row at a point, with a name
 * and no badge" is one mark rather than two that happen to look alike. What differs between the
 * two is the naming rule and the kind, so those are the arguments — and the kind is what decides
 * both the mark's shape and what a tap on it does, so it travels with the mark rather than being
 * re-derived where those questions are asked. A row's name is drawn beside its mark (issue #84)
 * and spoken with its kind (`label`).
 */
function catalogueMarks<T extends { id: string }>(
  placed: readonly { row: T; point: MapPoint }[],
  kind: 'community' | 'centers',
  name: (row: T) => string,
  label: (name: string) => string,
): MapMark[] {
  return placed.map(({ row, point }) => ({ kind, key: row.id, name: name(row), label: label(name(row)), point }));
}

/**
 * **The three populations for a given filter, each of them empty when its kind is off** — so
 * everything below (the marks, the region, the summary's figures and the selection lookup) is
 * computed from what is actually on the map rather than from what the device happens to hold.
 *
 * **A function of the filter rather than three `const`s, because it is asked twice** (M3l): once
 * for what to draw now, and once inside `toggleKind` for what a press is about to produce. The
 * alternative was an effect comparing the filter to its own previous value after the render had
 * already happened, and the linter is right to refuse the shape it needs — but the deeper reason
 * is §4.1: a second derivation of "which marks does this filter draw" is a second answer waiting
 * to disagree with the first.
 *
 * **Outside the component, and its answer kept between renders** (`useMemo` in `MapScreen`): the
 * map places every name beside every mark again whenever the marks it is handed change (DiveMap's
 * `sides`), and a fresh array on every render of this screen was a change on every render — every
 * name re-placed across the whole community catalogue, which #76's import makes large.
 */
function drawnFor(
  kinds: ReadonlySet<MapMarkKind>,
  dives: readonly Dive[],
  sites: readonly DiveSite[],
  centers: readonly DiveCenter[],
) {
  const places: MapSite[] = kinds.has('mine') ? groupDivesByPlace(dives, sites) : [];
  // **The catalogue sites that are not already standing under one of the diver's own marks.**
  // A dived site's mark and its community dot are not near each other, they are the same
  // coordinate: since #39 the diver's mark stands on the site's own position.
  // `sitesWithoutYourMark` (domain/mapSites.ts) settles it by identity rather than by distance,
  // and the place's sheet below carries the row's facts so nothing is lost with the dot.
  const communitySites = kinds.has('community')
    ? sitesWithoutYourMark(withPoints(sites), places)
    : [];
  const placedCentres = kinds.has('centers') ? withPoints(centers) : [];

  const marks: MapMark[] = [
    ...places.map((place): MapMark => ({
      kind: 'mine',
      key: place.key,
      // The mark's spoken name says the kind as well as the place, because three kinds are on
      // one map and the numeral that tells this one apart is invisible to a screen reader
      // (`format/display.ts`).
      label: formatDiveMarkLabel(place.label, place.dives.length),
      // The name drawn beside the mark (issue #84): the place alone — the pill with its count
      // already says these are your dives.
      name: place.label,
      point: place.point,
      // §3's "badge = count per site". Always drawn, including `1` — see `mapCount`
      // (theme/styles.ts) for why a bare mark for a single dive would be a legend.
      badge: String(place.dives.length),
    })),
    // `unnamedSite`/`unnamedCenter` rather than a literal, so a catalogue row with no name is
    // called on this map exactly what the rest of the app calls one (§4.1). §5 asks a new row
    // only for a name, so this is an edge rather than the norm — but a mark with no label at all
    // is a mark a screen reader cannot announce.
    ...catalogueMarks(communitySites, 'community', siteLabel, formatSiteMarkLabel),
    ...catalogueMarks(placedCentres, 'centers', centreLabel, formatCenterMarkLabel),
  ];
  return { places, placedCentres, marks };
}

/**
 * **A pill on this screen that leaves it** — the two directory links under the summary line, a
 * place's page and a new dive there (#157) from an open sheet, and since issue #21 a focused map's
 * *Directions*, which leaves for the device's maps app rather than for a screen of Ponor's.
 * `onPress` rather than an `href` for that reason: one of them does not navigate inside the app.
 *
 * §0.6's day-strip action: *"a bordered pill in tracked uppercase, not plain text, so it reads as
 * a control rather than a label"*. One component rather than three copies of a Pressable wrapping
 * a View wrapping a Text — this screen had one of them and grew two more in M3f, which is the
 * point at which a shape becomes a rule (§4.1).
 *
 * The 48 dp box (§0.5) is the Pressable and the pill inside it is smaller — `dayStripAction`'s own
 * "small visible control, generous hidden target" split.
 *
 * `announce` is for a label that does not name what it is about: *All sites* and *All centres*
 * say what they do, and *Site page* and *+ Log a dive* are about the sheet's place, so there it is
 * announced by name. That is Settings' rule for every row that opens something.
 *
 * **Each says where it goes** (#5): `mark` puts the line-size › (a page in Ponor) or ↗ (the
 * device's maps) after the words, and a form has neither. Held, the pill fills by what it stands on — `surface` over the
 * map's ground, `border` in the sheet, which is `surface` itself (`ground`).
 */
function MapPill({
  label,
  onPress,
  announce,
  mark,
  ground = 'pill',
  scheme,
  styles,
}: {
  label: string;
  onPress: () => void;
  announce?: string;
  mark?: 'page' | 'out';
  ground?: 'pill' | 'card';
  scheme: ColorScheme;
  styles: Styles;
}) {
  return (
    <Pressable
      style={styles.mapDirectoryAction}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={announce ?? label}
    >
      {(state) => (
        <View style={pressedStyle(styles, ground, styles.mapDirectoryActionPill)(state)}>
          <Text style={styles.mapDirectoryActionLabel}>{label}</Text>
          {mark !== undefined && <RowMark kind={mark} size="line" scheme={scheme} />}
        </View>
      )}
    </Pressable>
  );
}

/**
 * **The Map tab** (DESIGN.md §3): *"your dives grouped by site identity, not by geometry (badge =
 * count per site); tapping a site shows your dives there with a depth/temp summary; a toggle
 * between your dives, community sites and community centres"* — **a filter since M3e, so any
 * combination of the three is on the map at once.**
 *
 * Lives outside `src/app/` like every other screen, because expo-router sweeps that tree as
 * routes and a test file in it would ship to a diver's phone; `src/app/(tabs)/map.tsx` is the
 * one-line re-export that puts it in the bar.
 *
 * ── What is actually on this map, which is less than the sentence above suggests ───────────
 *
 * A mark needs coordinates, and since #39 there is one source: the catalogue's own positions,
 * `dive_sites.location` and `dive_centers.location`, which reach the device through a pull, or
 * from the create page when the diver gives a new place one (issue #19) — and §2.3 gives a new
 * place no position unasked. **The diver's own layer is drawn from the catalogue too**: a dive is
 * on the map at its site's position (`groupDivesByPlace`), so that layer waits for, and fails
 * with, the catalogue read as well as the logbook's. **Every one of the three filters therefore
 * has an empty case, and §1 binds all of them**: no dives, no catalogue, no permission, no network
 * and no account each open a tab that says something true.
 *
 * ── What this screen owns, and what it hands over ─────────────────────────────────────────
 *
 * It owns the filter, the selection, and which sentence each state deserves. Everything else
 * belongs to somebody: `domain/mapSites.ts` groups the dives, positions each mark, decides which
 * catalogue rows still need one; `hooks/useOpeningView.ts` decides where the map opens; `domain/logbookStats.ts` counts and
 * finds the deepest, exactly as it does for the Dives header, so "how many dives" cannot mean two
 * things; `format/display.ts` writes every sentence with a figure in it and every mark's spoken
 * name; `components/DiveMap.tsx` draws the surface and owns the mark vocabulary, and is the only
 * file in the app that imports `react-native-maps`. There is no `db.select()` here and no second
 * reading of anything.
 *
 * ── The colour question, answered where it belongs ────────────────────────────────────────
 *
 * §0.1 spends every hue on depth and a map is made of colour, so "does a pin take its depth
 * band?" had to be settled. It does not; `components/DiveMap.tsx` carries the three arguments
 * and the option that was rejected. The consequence for THIS file is the part worth seeing from
 * here: the depth palette appears on this screen exactly where it appears on every other one —
 * on the `DiveRow`s inside the site sheet, each depth in its own band, beside its own number.
 *
 * ── Pointed at one place (issue #21) ──────────────────────────────────────────────────────
 *
 * With a `focus`, this is the map *Show on map* pushes over a dive, a site's page or a centre's
 * page (`navigation/mapFocusLink.ts`, which says why it is pushed rather than the tab switched
 * to). It is this same screen rather than a second one, because everything the Map tab does — the
 * filter, the sheet, the refit, the empty and failing states — is what a map pointed at a place
 * should do too; a second map screen would be every rule above written twice. **Four things
 * differ, and nothing else:**
 *
 *  1. it opens on the place (`focusRegion`) rather than where the tab does, and not until the reads
 *     it needs have answered — a `MapView` reads its region once (M3l), so a map opened early on
 *     the wrong place could not be moved to the right one without a visible jump;
 *  2. the place's own kind of mark is switched on (`FOCUS_SHOWS`), and its mark starts selected,
 *     so the place opens with its sheet already up; what is switched here is not remembered (#158);
 *  3. a `‹ Back` above the title, because this screen is pushed and the Map tab is not;
 *  4. a *Directions* pill, which hands the place to the device's maps app (`platform/mapsLink.ts`)
 *     — what #3's card did before it, kept one tap away rather than given up.
 *
 * **Offline it behaves exactly as the Map tab does** (§1): the place, its mark and the sheet come
 * from the device's own tables, and only Apple's tiles need a network.
 */
export default function MapScreen({ focus }: { focus?: MapFocus } = {}) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const units = useUnitSystem();
  const viewer = usePlaceViewer();
  const insets = useSafeAreaInsets();
  const card = useWindowLayout().rail !== 'none';
  const { dives, numbers, resolved, error } = useDives();
  // Task 6's row sparkline map — its own hook (see that file's own docblock for why), read
  // alongside `useDives()` and, deliberately, with neither of its own `resolved`/`error`
  // consulted: a failed sample-series read must not blank this screen's sheet the way a
  // failed DIVES read does.
  const { shapes } = useDiveSampleShapes();
  const catalogue = useDiveSites();
  // The centres half of the catalogue (M3c) — its own hook rather than a field on
  // `useDiveSites()`, so a failed centres read cannot take the community sites off the map
  // (db/useDiveCenters.ts). Now that both are drawn at once, that split is what lets one of them
  // fail while the other keeps its marks.
  const centres = useDiveCenters();
  /**
   * **What is switched on**: what the diver last left on, on this device (#158), until they press a
   * switch here. From the first press the press is the answer, so a stored choice that is read late
   * cannot take it back. A focused map adds the kinds its own place needs (`FOCUS_SHOWS`).
   */
  const layers = useMapLayers();
  const [picked, setPicked] = useState<ReadonlySet<MapMarkKind> | null>(null);
  // As words rather than a set, so the marks below are built again only when the words change: the
  // stored list is a new array at every read.
  const left = kindsFrom(layers.stored, focus?.kind).join(' ');
  const shown = useMemo(() => picked ?? new Set(MAP_MARK_KINDS.filter((kind) => left.split(' ').includes(kind))), [picked, left]);
  /** Whether the first download of the catalogue is still under way, or failed (#158). */
  const download = useCatalogueDownload();
  /** A map waiting for its marks: the catalogue is on its way, and the diver has a kind of it on. */
  const filling = (download === 'running' || download === 'failed') && (shown.has('community') || shown.has('centers'));
  const [chosen, setChosen] = useState<MapMarkRef | null | typeof FOCUSED>(focus === undefined ? null : FOCUSED);

  /**
   * **The place this map is pointed at, once the reads have found it** (issue #21) — or `'pending'`
   * while one it needs has not answered, or `null` when there is nothing to point at (no focus, a
   * record that is gone or has no position). `domain/mapFocus.ts` owns which mark
   * a record is; this only says which reads have answered.
   */
  const target =
    focus === undefined
      ? null
      : focusTarget(focus, {
          dives: resolved ? dives : null,
          sites: catalogue.resolved ? catalogue.sites : null,
          centers: centres.resolved ? centres.centers : null,
        });
  const found = target === null || target === 'pending' ? null : target;
  /**
   * **A focus looked for and not found is let go of at once** (#27's review). Without this the
   * selection stays `FOCUSED` while the map opens on everything, and a sync that brings the place
   * in later would select its mark and pop its sheet on its own — over a camera that never moved,
   * since a `MapView` reads its region once. The map had already opened as the Map tab does; a
   * place that arrives afterwards is one more mark on it, like any other.
   *
   * Set during render rather than in an effect: React's own pattern for state derived from what a
   * render saw, applied before the frame is painted, so no frame shows the stale selection. The
   * guard makes it settle in one extra pass.
   */
  if (chosen === FOCUSED && focus !== undefined && target === null) setChosen(null);
  const selected: MapMarkRef | null = chosen === FOCUSED ? (found?.mark ?? null) : chosen;

  /**
   * **A page this map links to, or — when it is the very page beneath the map — the way back to
   * it** (#27's two reviews). A focused map is pushed over a dive, a site or a centre, and its sheet
   * and marks link to exactly those kinds of page; pushing the one beneath again would stack
   * site → map → site → map, and Back would walk the repeats.
   *
   * **Only when the map says it was pushed over that page** (`overItsPage`), never inferred from
   * the focus alone: a link into a running app sits over whatever was showing — going back from
   * it would land on the wrong page and leave the record's own page unreachable from its map. Every other page is
   * pushed as on the Map tab.
   */
  const openPage = (kind: MapFocusKind, id: string, href: Href) => {
    // The sheet it left from is there on the way back: not gone with a late fix (#159).
    touched();
    if (focus?.overItsPage === true && focus.kind === kind && focus.id === id) leaveTo(mapFocusOrigin(focus));
    else router.push(href);
  };

  /**
   * A new dive at the place a sheet is about (#157), where one can be offered (`useLogDive`). It comes
   * back to this map, with the sheet still open.
   */
  const openNewDive = useLogDive();
  const logDive = (kind: PlaceKind, id: string) =>
    openNewDive === null
      ? null
      : () => {
          touched();
          openNewDive(kind, id);
        };

  /**
   * **Switching anything clears the selection, including the two kinds the open sheet is not
   * about** — and the bluntness is deliberate rather than unexamined.
   *
   * A sheet describes a mark, so it has to close when that mark stops being drawn. The narrow
   * version of that rule — clear only when the sheet's own kind is switched off — is **wrong in a
   * way M2n already measured once**: the sheet would close on the way out and *reopen* on the way
   * back, on a mark the diver never pressed. And the coupling is not only within a kind, because
   * switching *dives* on takes a community site off the map (`sitesWithoutYourMark`), so a site's
   * open sheet has to close on a press about something else.
   *
   * The cost is one sentence long and is the honest half: a diver reading Blue Hole's dives who
   * switches centres on loses the sheet and taps the mark again. A selection that survived would
   * have to prove, for every combination, that it was still drawn — and "it is still drawn" is
   * exactly what could not be proved cheaply enough to be worth the risk of re-opening one.
   *
   * **And it may move the camera** — `refit` below, M3l's answer to a kind switched on landing
   * off-frame. The next filter is built here rather than inside a `setPicked` updater precisely
   * because the refit needs it: the decision is about what this press is going to draw, and an
   * updater's answer is not available to the code that asked for it. One press is one event, so
   * there is no batching for the functional form to protect against.
   */
  const toggleKind = (kind: MapMarkKind) => {
    const next = new Set(shown);
    if (!next.delete(kind)) next.add(kind);
    setPicked(next);
    // A map about one place keeps no choice: what is switched there was about that place.
    if (focus === undefined) saveMapLayers(MAP_MARK_KINDS.filter((each) => next.has(each)));
    setChosen(null);
    refit(kind, next);
  };

  // The marks' spoken labels and an unnamed row's name are worded in the language the app is in,
  // so a change of language is a change of marks: `language` is not read by `drawnFor`, but its
  // answer is stale without it.
  const language = activeLanguage();
  const onMap = useMemo(
    () => drawnFor(shown, dives, catalogue.sites, centres.centers),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `language`: see above.
    [shown, dives, catalogue.sites, centres.centers, language],
  );
  const { places, placedCentres, marks } = onMap;
  /**
   * **How many of each kind there are, switched on or not** — the sheet's figures (issue #113):
   * the dives at a place the map can draw, and the sites and the centres that have a position.
   * Counted from the rows rather than by building every mark a second time (review of PR #124:
   * `drawnFor` names thousands of marks, and this runs at every catalogue page). A site you have
   * dived counts here like any other, though on the map your own mark stands for it.
   */
  const held = useMemo(() => {
    const own = groupDivesByPlace(dives, catalogue.sites);
    const sites = withPoints(catalogue.sites).map(({ point }) => point);
    return {
      own: own.map((place) => place.point),
      dives: own.reduce((count, place) => count + place.dives.length, 0),
      sites,
      centres: withPoints(centres.centers).length,
    };
  }, [dives, catalogue.sites, centres.centers]);

  /**
   * **Where the map opens** (#158, `useOpeningView`): on the diver's own places, around them, or on the
   * opening view. On a focused map, the place, clear of its sheet, and no map at all until the place has been looked for (`'pending'`), for the reason this screen's docblock
   * gives. A focus that found nothing opens the way the tab does rather than on nowhere.
   *
   * **No marks is still no map**: the sentences below are what this screen shows when nothing is drawn,
   * and a map centred on a place with nothing on it would be both at once. Except while the catalogue is
   * on its way (`filling`): its marks land on the map the diver is already looking at.
   */
  const opening = useOpeningView({
    ready: resolved && catalogue.resolved && layers.resolved && target === null,
    own: held.own,
    sites: held.sites,
  });
  const opensOn = found !== null ? focusRegion(found.point) : target === 'pending' ? null : opening.region;
  // A map that has been drawn keeps its place when what it was pointed at goes, merged away by a sync:
  // deciding again would take the map off the screen and put it back somewhere else.
  const [drawnOn, setDrawnOn] = useState<MapRegion | null>(null);
  if (drawnOn === null && opensOn !== null) setDrawnOn(opensOn);
  const start = opensOn ?? drawnOn;
  // Not while the catalogue is on its way: its first places are not the nearest ones.
  const reaching = useReachingView(start, marks, !filling);
  const region = marks.length > 0 || filling ? reaching : null;

  /**
   * ── Switching a kind on must not leave it off-frame (M3l) ──────────────────────────────────
   *
   * **The defect this answers, in the state it was found in:** switching sites and centres on made
   * the header read `1 dive · 2 sites · 1 centre` while the map went on showing only the dive.
   * `region` above is handed to `initialRegion`, which a `MapView` reads once — so it frames the
   * marks that existed at MOUNT and every later value of it is ignored. That was written down as a
   * deliberate property ("switching a kind on adds its marks without moving the camera off what
   * the diver was looking at"), and it is right about the case it describes and wrong about the
   * case that actually arrives: the community catalogue comes down from a sync and is nowhere near
   * wherever the map happens to be sitting, so the ordinary first use of this filter is a header
   * counting rows over a map showing none of them.
   *
   * **The rule and the judgement in it belong to `refitRegion`** (domain/mapSites.ts) — refit only
   * for a kind that has just arrived and has nothing in view; never for one switched off, never
   * for one that arrived with no marks, never to a frame that leaves anything else behind. What
   * lives HERE is the only part that is about this screen: which kind was just pressed and which
   * way, what that press is about to draw, and where the camera is.
   *
   * **Decided in the press rather than in an effect.** An effect would have to notice the filter
   * changing by comparing it with its own previous value *after* the fact and then set state from
   * inside itself, which is the cascading-render shape the linter refuses — and the press already
   * knows everything the decision needs, so the effect would have been reconstructing it.
   *
   * **Neither of these is state.** `map` is a command channel, not a value to
   * render; `camera` changes at the end of every pan the diver makes and nothing on this screen
   * draws it, so as state it would repaint the whole tab for a fact nobody can see. `camera` is told
   * by `DiveMap` when the map opens, starts to move and comes to rest, and by this screen as it sends
   * the map off, so it is never about a map other than the one on screen.
   */
  const map = useRef<DiveMapHandle | null>(null);
  const camera = useMapCamera();
  /** Whether the map stands on the diver. State, unlike `camera`, because the glyph draws it — and a
   * boolean, so the tab repaints when a pan leaves them or comes back, not at the end of every pan. */
  const [onDiver, setOnDiver] = useState(false);
  /**
   * ***Show where I am*** (#159; `useLocate` owns when the phone is asked, the dot and a late answer).
   *
   * **Around the diver, as the Map opens on them** (the owner's pick A): `aroundRegion`, over every site
   * on the device whatever is switched on, so the press leads back to the one view this screen calls the
   * start. Not over a catalogue still coming down: the first places to land are not the nearest
   * ones. The zoom the map had was not kept, because a diver with no dives starts on a continent, and
   * centring a continent on them shows them nothing.
   *
   * The open sheet goes, since its place is no longer what the map shows. With no map on the screen by
   * the time the phone answers (the last kind switched off meanwhile) there is nothing to move, and the
   * next map opens where it opens.
   */
  const { granted, here, refusal, locating, locate, touched, forgetRefusal } = useLocate({
    find: freshRoughPosition,
    camera: camera.now,
    // A nudge is not going elsewhere, and neither is the map growing as a line over it goes.
    moved: (from, to) => !centredOn(to, from),
    go: (at) => {
      if (map.current === null) return;
      const around = aroundRegion(at, download === 'running' || download === 'failed' ? [] : held.sites);
      // Recorded as it is sent, as `refit`'s own moves are: the map reports only where the flight ends.
      camera.at(around);
      setChosen(null);
      map.current.moveTo(around);
    },
    opened: found === null ? opening.around : null,
  });
  // **A refusal goes when the diver leaves the tab.** A tab is never closed, so *Try again* would
  // otherwise stand over the map for good. On the way back too, for one that came while they were away.
  useFocusEffect(
    useCallback(() => {
      forgetRefusal();
      return forgetRefusal;
    }, [forgetRefusal]),
  );
  const standsOnThem = (region: MapRegion | null) => region !== null && here !== null && centredOn(region, here);
  // **Asked again when where they are changes, not only when the map moves** (review of PR #208), as the
  // render that brings it: a fix may be kept with the map left alone, and a browser asked for less motion
  // lands the map, and reports it, before the fix it was sent to has reached this screen.
  const [askedOf, setAskedOf] = useState(here);
  if (askedOf !== here) {
    setAskedOf(here);
    setOnDiver(standsOnThem(camera.last()));
  }
  const rememberCamera = (settled: MapRegion) => {
    camera.at(settled);
    setOnDiver(standsOnThem(settled));
  };
  const refit = (kind: MapMarkKind, next: ReadonlySet<MapMarkKind>) => {
    // **Not for the centres while they wait** (#158): the nearest may be too far out for a centre to be
    // drawn at all. The sheet's row says *when you zoom in*, and the map stays.
    if (kind === 'centers' && next.has('community')) return;
    const drawn = drawnFor(next, dives, catalogue.sites, centres.centers).marks;
    // **What has just arrived, and there is deliberately no branch on which way the switch went.**
    // Switching a kind OFF makes this empty by construction — `drawnFor(next)` draws none of a kind
    // that is not in `next` — and `refitRegion` is what turns no arrivals into no move. A
    // `switchedOn ? … : []` was written here first and taken out again: it is a second statement of
    // a rule the line above already enforces, and the mutation pass confirmed nothing could ever
    // catch it being wrong (§10 declines a guard that cannot fail).
    const arriving = drawn.filter((mark) => mark.kind === kind);
    const target = refitRegion(camera.last(), arriving.map((mark) => mark.point));
    if (target === null) return;
    camera.at(target);
    map.current?.moveTo(target);
  };

  const root = [styles.screen, { paddingTop: screenTopInset(insets.top) }];

  /**
   * **A focused map's way back** — the dive detail's own control (`detailBack`, §0.6's one
   * treatment for leaving), above the title rather than beside it, because the capsule already
   * holds the title's trailing edge. `leaveTo` pops to the page *Show on map* was pressed on; the
   * fallback is only for a cold deep link with nothing under the map (`mapFocusOrigin`).
   */
  const back =
    focus === undefined ? null : (
      <Pressable
        style={pressedStyle(styles, 'dim', styles.detailBack)}
        onPress={() => leaveTo(mapFocusOrigin(focus))}
        accessibilityRole="button"
        accessibilityLabel={t('back.anyLabel')}
      >
        <Text style={styles.detailBackLabel}>{t('back.any')}</Text>
      </Pressable>
    );

  /**
   * The large title, drawn on every branch — this screen names itself in the same words, the
   * same treatment and the same place whether it is showing a map, a message or nothing yet,
   * exactly as `DivesScreen`'s does across its four states.
   */
  const title = <Text style={styles.mapTitle}>{t('map.title')}</Text>;

  /**
   * **How many of each kind the map holds, switched on or not** — the sheet's figures (issue #113).
   * None for a kind whose read has not answered or failed (§10: a screen with no answer must not
   * state one); the dives wait for the sites as the line under the title does (#39).
   */
  const heldCount: Record<MapMarkKind, number | null> = {
    mine: resolved && error === undefined && catalogue.resolved && catalogue.error === undefined ? held.dives : null,
    community: catalogue.resolved && catalogue.error === undefined ? held.sites.length : null,
    centers: centres.resolved && centres.error === undefined ? held.centres : null,
  };

  /**
   * **The sheet's rows: one per kind, always all three, in `MAP_MARK_KINDS`' own order** (issue
   * #113), so a row never moves and a diver aims at the same place every time — what a set of
   * switches has to do, and what M3c's "the two you are not on" could not. Each row shows the mark
   * it puts on the map (issue #84): the sheet is the map's legend.
   */
  const layerRows: readonly LayerRow[] = MAP_MARK_KINDS.map((kind) => {
    const count = heldCount[kind];
    return {
      key: kind,
      glyph: <MapKindGlyph kind={kind} on={false} scheme={scheme} />,
      name: t(KIND_NAME[kind]),
      meta:
        count === null
          ? null
          : kind === 'centers' && shown.has('community')
            ? t('map.whenCloser', { centres: KIND_COUNT[kind](count) })
            : KIND_COUNT[kind](count),
      on: shown.has(kind),
      label: t(shown.has(kind) ? KIND_SWITCH[kind].hide : KIND_SWITCH[kind].show),
      onPress: () => toggleKind(kind),
    };
  });

  /**
   * **The filter is drawn on every branch — including the failing ones** (issue #113: the owner's call,
   * in place of M3e's three switches in this capsule), and *Show where I am* before it while there is a
   * map (#159).
   *
   * That is a deliberate difference from the Dives screen, which drops its capsule when the
   * logbook has not been read: there the glyphs act on the data (search it, add to it), so a
   * capsule over an unread list offers actions on nothing. This one acts on the SCREEN. A diver
   * whose logbook read failed can still switch the community on and look at that, and taking the
   * control away would strand them on the broken half with no way across.
   */
  const [layersOpen, setLayersOpen] = useState(false);
  const capsuleActions: readonly CapsuleAction[] = [
    // Only over a map (#159): without one a press has nothing to bring anywhere. The filter stands after
    // it, so it keeps its place at the edge either way.
    ...(region === null ? [] : [locateAction({ on: granted && onDiver, locating, onPress: locate })]),
    { key: 'layers', symbol: MAP_FILTER_GLYPH, label: t('map.layersOpen'), onPress: () => setLayersOpen(true) },
  ];

  /**
   * **How much of each switched-on kind is on the map, or nothing at all for a kind that has no
   * answer yet** (§10: a screen with no answer must not state one — an unread table and an empty
   * one are the same `[]`).
   *
   * A **failed** read is deliberately also `null` here rather than `0`: it is reported by the
   * notice below instead, because `0 sites` over a failure is a figure the screen does not have.
   *
   * The dives figure counts every dive at a drawn place against every dive in the logbook (#40), which is what
   * the badges add up to; `logbookStats` and `groupDivesByPlace` both count every dive,
   * so the two cannot disagree. **It waits for the sites read as well** (#39): a dive is
   * drawn at its site's position, so until the sites are read the figure on the map is not known.
   */
  const divesOnMap = places.reduce((count, place) => count + place.dives.length, 0);
  const allDives = logbookStats(dives).dives;
  const sitesAnswered = catalogue.resolved && catalogue.error === undefined;
  // **No dives is said only when nothing else is** (#158): a diver with none is here for the places, and
  // `0 dives` before them is a reproach.
  const saysDives = shown.has('mine') && (allDives > 0 || shown.size === 1);
  // Nor `0 centres` while they are on their way: the sites come down first.
  const landing = (rows: readonly unknown[]) => filling && rows.length === 0;
  const counts = formatMapSummary(
    saysDives && resolved && error === undefined && sitesAnswered ? { onMap: divesOnMap, known: allDives } : null,
    // **A site you have dived is a site** (#158): your own mark stands for it, but `3730 of 3733 sites`
    // over a map that shows all of them would be three sites missing.
    shown.has('community') && sitesAnswered && !landing(catalogue.sites) ? { onMap: held.sites.length, known: catalogue.sites.length } : null,
    shown.has('centers') && centres.resolved && centres.error === undefined && !landing(centres.centers)
      ? { onMap: placedCentres.length, known: centres.centers.length }
      : null,
  );
  /** Whether any of the catalogue is on the device yet. */
  const landed = catalogue.sites.length + centres.centers.length > 0;
  const summary = !filling
    ? counts
    : landed
      ? download === 'running' && counts !== null
        ? t('map.stillDownloading', { places: counts })
        : counts
      : download === 'running'
        ? t('map.downloading')
        : null;

  /**
   * **A read that failed, for a kind the diver switched on** — said whether or not there is still
   * a map, which is the state a mode never had. With one layer a failure meant an empty screen
   * and the sentence was the screen; with three filters the catalogue can fail while the diver's
   * own dives are on the map, and saying nothing would quietly draw fewer marks than were asked
   * for.
   *
   * **One sentence per distinct failure, not per kind.** `catalogueUnreadable` (domain/
   * logbook.ts) is one sentence about "the community catalogue", and both catalogue reads failing
   * at once is one thing gone wrong — printing it twice would be the screen counting its own
   * tables at the diver. **The diver's own layer reads the sites too** (#39: a dive stands at its
   * site's position), so a failed sites read is said for that layer as well.
   */
  const failures: string[] = [];
  if (shown.has('mine') && error) failures.push(logbookUnreadable());
  if (
    ((shown.has('mine') || shown.has('community')) && catalogue.error) ||
    (shown.has('centers') && centres.error)
  ) {
    failures.push(catalogueUnreadable());
  }

  /**
   * **Why a switched-on kind has nothing on the map — one sentence each, and only when the map
   * is empty.**
   *
   * The split is the rule rather than a layout convenience. A **failure** is always said, because
   * it is the one state where the map is silently not showing what the diver asked for. An
   * **emptiness** is said only when there is nothing else to look at: the summary line's own
   * `0 sites` reports it in the line the screen was drawing anyway, and a paragraph explaining an
   * empty catalogue over a map full of the diver's own dives is a reproach for something they did
   * not do.
   *
   * Each sentence **names a gesture**, which is M2n's rule and the reason there are two of them
   * per kind rather than one: "you have none" and "none of yours has a position" are different
   * problems with different answers, and a diver told only "nothing here" has been given no way
   * to act.
   */
  const emptiness = (): string[] => {
    // Not over a map that is filling, nor before it is known which kinds are on and whether the
    // catalogue ever came down (#158).
    if (marks.length > 0 || filling || !layers.resolved || download === 'unread') return [];
    const reasons: string[] = [];
    if (shown.has('mine') && resolved && !error) {
      if (allDives === 0) {
        reasons.push(t('map.noDives'));
      } else if (sitesAnswered) {
        // **A different sentence from the one above it, and not a fault.** A dive is drawn at its
        // site's position (#39), and a site needs nothing but a name (§5), so a full logbook at
        // sites with no position is an ordinary state — and the sentence has to name the gesture,
        // because nothing on this screen sets a position (see the note at the foot of this file).
        // Asked only once the sites are read: before that, the map's emptiness is not known.
        // **A counted noun inside a sentence, so the sentence carries the count** rather than
        // interpolating a phrase built elsewhere: Czech puts the noun in the genitive after
        // *z vašich* and a nominative count phrase dropped in here would read wrong and pass
        // every test (§4.1's Czech case-government note, `cs.ts`).
        reasons.push(t('map.noDiveSitePositions', { count: allDives }));
      }
    }
    if (shown.has('community') && catalogue.resolved && !catalogue.error) {
      if (catalogue.sites.length === 0) {
        // **One sentence for a guest and a signed-in diver alike** (#28). Community rows reach a
        // device through a download, a guest's included, so both are waiting for the same thing:
        // the next sync. (Until #28 a guest read no community rows and was told sites arrive with
        // an account.)
        reasons.push(t('map.noSites'));
      } else {
        // **The device holds sites and none of them can be drawn, which is a different sentence
        // from "there are none"** — and it did not exist before M3e, though the state always
        // did: the community layer said "No community sites here yet" over a device holding
        // thirty of them, because it only ever counted the ones it could position. A new site
        // needs nothing but a name (§5): it takes the phone's position when the diver presses *Use
        // current position* on the create page (and took the dive's pin until #39), so a catalogue
        // of rows with no position is ordinary — and the sentence names the way to give the next
        // one a position. *On this phone* rather than *community*: a guest's own sites are drawn
        // in this layer too. The centres layer has had its own version of this sentence since M3c;
        // this is the sibling it should always have had.
        reasons.push(t('map.noSitePositions', { count: catalogue.sites.length }));
      }
    }
    if (shown.has('centers') && centres.resolved && !centres.error) {
      if (centres.centers.length === 0) {
        // **The same one sentence**, for the same reason (#28).
        reasons.push(t('map.noCentres'));
      } else {
        // §2.3 is why: *"a centre inherits its name alone — the form's pin is where the diver
        // entered the water, so writing it to a centre files a dive site as the shop's address"*.
        // So a centre has a position only when someone gave it one — a catalogue that surveyed it,
        // or a diver setting one on the map page from the create page — and the honest answer is
        // to send the diver to the list, where a centre with no position is still a row.
        // This one used to compose `formatCenterCount`'s phrase into the sentence, which is
        // the exact shape Czech breaks — so the sentence declines the noun itself, in both
        // languages, and the two forms are byte-identical to what that composition produced.
        reasons.push(t('map.noCentrePositions', { count: centres.centers.length }));
      }
    }
    // **Nothing switched on is a legitimate state and the sheet is what says so** — no row is
    // outlined, which is a diver's own doing rather than a failure. What it may not be is a blank
    // screen, so the sentence names all three kinds and where to switch them on.
    if (shown.size === 0) {
      reasons.push(t('map.nothingSelected'));
    }
    return reasons;
  };

  const messages = emptiness();

  /**
   * The mark whose sheet is open — **looked up in what is actually drawn** rather than stored, so a
   * selection that outlives its mark closes the sheet instead of describing something that is gone: a
   * dive deleted on another screen, a pull that merges a site away, a filter that took the mark off the
   * map, a sign-out that took the catalogue.
   */
  const chosenMark = selected === null ? undefined : marks.find((mark) => mark.kind === selected.kind && mark.key === selected.key);
  // And it is let go of, or the mark's return would open a sheet nobody pressed for (M2n's rule): a
  // sign-out takes the catalogue, and the next download brings it back.
  //
  // **Unless the site is on the map still, as the diver's own**: its first dive, logged from this very
  // sheet (#157), turns the catalogue's mark into theirs, and the sheet goes with it.
  if (selected !== null && chosenMark === undefined) {
    const own = selected.kind === 'community' ? catalogueSiteIdentity(selected.key) : null;
    const theirs = own === null ? undefined : marks.find((mark) => mark.kind === 'mine' && mark.key === own);
    setChosen(theirs === undefined ? null : { kind: theirs.kind, key: theirs.key });
  }

  /**
   * **What a pressed mark does: it opens its sheet, whichever kind it is** (#158, the owner's pick 4 A,
   * reversing M3f's *a catalogue row goes to its page*). `components/PlaceSheet.tsx` has why.
   */
  const pressMark = (mark: MapMark) => {
    touched();
    setChosen({ kind: mark.kind, key: mark.key });
  };

  /** The map moves out from under a sheet that would hide the mark it is about, once, as the sheet comes
   * to stand. A wide window's card covers a corner, and a mark beside it stays put. */
  const clearSheet = ({ height, width }: LayoutRectangle) => {
    if (chosenMark === undefined) return;
    const inset = card ? MAP_CARD_INSET : 0;
    map.current?.reveal(chosenMark.point, {
      height: height + inset,
      left: inset,
      right: inset + width,
    });
  };

  /**
   * **The sheet for the chosen mark.** A place the diver has dived is a group of their dives, with what
   * the catalogue knows about it when it knows it at all; the other two are a row of the catalogue.
   *
   * The site behind a dived place is matched by `catalogueSiteIdentity` (domain/siteIdentity.ts), the
   * rule that decided the mark, and read from the whole catalogue without asking the filter: switching
   * sites off says "do not put the catalogue on my map", not "do not tell me what my own site is".
   */
  const sheetFor = (mark: MapMark) => {
    const place = mark.kind === 'mine' ? places.find((each) => each.key === mark.key) : undefined;
    const center = mark.kind === 'centers' ? centres.centers.find((row) => row.id === mark.key) : undefined;
    const row =
      mark.kind === 'centers'
        ? undefined
        : catalogue.sites.find((each) => (mark.kind === 'mine' ? catalogueSiteIdentity(each.id) : each.id) === mark.key);
    const page =
      center !== undefined
        ? {
            label: t('map.centrePage'),
            name: centreLabel(center),
            open: () => openPage('center', center.id, `/center/${center.id}`),
            log: logDive('center', center.id),
          }
        : row !== undefined
          ? {
              label: t('map.sitePage'),
              name: siteLabel(row),
              open: () => openPage('site', row.id, `/site/${row.id}`),
              log: logDive('site', row.id),
            }
          : null;
    return (
      <PlaceSheet
        key={`${mark.kind}:${mark.key}`}
        scheme={scheme}
        card={card}
        name={mark.name}
        // §3's "depth/temp summary". `logbookStats` is the same owner the Dives header asks and
        // `waterTempRange` its map-side sibling; `formatSiteSummary` owns the words. The depth in it
        // takes no band colour — it is an aggregate over the dives at this place (§0.6's ruling for the
        // header, for the identical reason).
        figures={place === undefined ? null : formatSiteSummary(logbookStats(place.dives), waterTempRange(place.dives), units)}
        line={center !== undefined ? formatCenterGlance(center, viewer) : row !== undefined ? formatSiteGlance(row, units, viewer) : null}
        text={place === undefined ? ((center ?? row)?.description?.trim() || null) : null}
        action={
          page !== null && (
            <View style={styles.mapSheetActions}>
              <MapPill
                label={page.label}
                onPress={page.open}
                announce={t('common.open', { name: page.name })}
                mark="page"
                ground="card"
                scheme={scheme}
                styles={styles}
              />
              {/* No ›: it opens a form, not a page to read (#5). */}
              {page.log !== null && (
                <MapPill
                  label={t('map.logDive')}
                  onPress={page.log}
                  announce={t('map.logDiveAt', { name: page.name })}
                  ground="card"
                  scheme={scheme}
                  styles={styles}
                />
              )}
            </View>
          )
        }
        footInset={card ? 4 : sheetBottomInset(insets.bottom, 4)}
        onClose={() => setChosen(null)}
        onStand={clearSheet}
      >
        {/* **And here is where the depth palette lives on this screen** — one `DiveRow` per dive, each
            with its own depth in its own band, beside its own number, exactly as on the logbook. Nothing
            about a dive is re-rendered specially for the map. */}
        {place !== undefined && (
          <FlatList
            data={place.dives}
            keyExtractor={(dive) => dive.id}
            renderItem={({ item }) => (
              <DiveRow
                dive={item}
                number={numbers.get(item.id)}
                points={shapes.get(item.id)}
                scheme={scheme}
                units={units}
                onPress={(id) => openPage('dive', id, `/dive/${id}`)}
                // The sheet is `surface`, so a held row fills `border` (#5).
                ground="card"
              />
            )}
            // The device's own clearance, not a constant — `sheetBottomInset` (theme/styles.ts) owns
            // it, and what a phone reports on a screen inside `(tabs)` already contains the Liquid Glass
            // bar. The sheet's bottom edge IS the display's there, so without this the last dive scrolls
            // under it.
            contentContainerStyle={[
              styles.mapSheetList,
              // A card stands clear of the bar and of the edge (#143), and needs air alone.
              { paddingBottom: card ? 8 : sheetBottomInset(insets.bottom, 8) },
            ]}
          />
        )}
      </PlaceSheet>
    );
  };

  /** Whether the row of pills under the line is drawn: a focused map's *Directions*, the two directories. */
  const hasWays = found !== null || shown.has('community') || shown.has('centers');

  return (
    <View style={root}>
      {back}
      {/* The region the capsule floats in — its top edge is the title's top edge, which is what
          lets `capsuleFloat` say `top: 0` and mean "beside the title". The same arrangement
          `divesListArea` makes on the Dives screen, and the reason that style is now named for
          the rule rather than for that screen. */}
      <View style={styles.mapArea}>
        {title}
        {summary !== null ? <Text style={styles.mapSummary}>{summary}</Text> : hasWays && <View style={styles.mapSummaryRoom} />}
        {/* **The ways into the two directories, each while its own kind is switched on** (M3c for
            centres, M3f for sites). §0.6's day-strip action — "a bordered pill in tracked
            uppercase, not plain text, so it reads as a control rather than a label" — because that
            is exactly what these are, and inventing a second treatment for one control is what
            §0.6 exists to stop.

            They are tied to the filter rather than living in the capsule for a measured reason:
            the header's trailing reserve is derived from a glyph COUNT, so a glyph that appeared
            in one state only would either under-reserve there or leave a column of empty header on
            the others. And they are drawn on **every** branch, the failing one included, on the
            same reasoning the capsule is: a directory reads the same table and says so for itself,
            and a control that vanished when the data failed would strand a diver on the broken
            half.

            **One row for both.** A second row would push the map down by a row's height for a
            diver who switched both kinds on, and the two pills are the same object about two
            tables; the row is only drawn at all when at least one of them is in it.

            **A focused map's *Directions* leads the row** (issue #21). Before #21 *Show on map*
            opened the device's maps, which gave a diver directions to the site for free; the
            focused map keeps that one tap away rather than giving it up. Here rather than in the
            place's sheet because it is the focused place's and stays when its sheet is closed or
            another mark's is open. It is not the filter's, so it is drawn whatever is switched
            on. */}
        {hasWays && (
          <View style={styles.mapDirectoryRow}>
            {found !== null && (
              <MapPill
                label={t('map.directions')}
                onPress={() => openInMaps(found.point, focusLabel(found))}
                announce={t('map.directionsTo', { name: focusLabel(found) })}
                mark="out"
                scheme={scheme}
                styles={styles}
              />
            )}
            {shown.has('community') && (
              <MapPill
                label={t('map.allSites')}
                onPress={() => router.push('/sites')}
                mark="page"
                scheme={scheme}
                styles={styles}
              />
            )}
            {shown.has('centers') && (
              <MapPill
                label={t('map.allCentres')}
                onPress={() => router.push('/centers')}
                mark="page"
                scheme={scheme}
                styles={styles}
              />
            )}
          </View>
        )}
        {filling && download === 'failed' && (
          <View style={styles.mapNotice}>
            <Text style={styles.mapNoticeText}>{t('map.downloadFailed')}</Text>
          </View>
        )}
        {/* Why *Show where I am* did not (#159), in the words the maps and the picker share. */}
        {refusal !== null && (
          <View style={styles.mapNotice}>
            <Text style={styles.mapNoticeText}>{roughPositionRefusalSentence(refusal)}</Text>
          </View>
        )}
        {failures.map((sentence) => (
          <View key={sentence} style={styles.mapNotice}>
            <Text style={styles.mapNoticeText}>{sentence}</Text>
          </View>
        ))}
        {messages.length > 0 && (
          <View style={styles.centerFill}>
            {messages.map((sentence) => (
              <Text key={sentence} style={styles.messageText}>
                {sentence}
              </Text>
            ))}
          </View>
        )}
        {/* The map is drawn only when there is something to put on it, or on its way (`filling`): §1 would
            rather open a tab that says something true than a map with nothing on it and no word why.

            **`region` frames the map when it opens; a `moveTo` on the handle is the only thing
            that moves it afterwards** (M3l). `initialRegion` is read once, which is why a filter
            switched on after mount needed a channel of its own rather than a recomputed prop —
            see `refit` above for the defect that cost, and `refitRegion` for when the camera may
            move and when it may not. Switching a kind on still adds its marks without moving the
            camera *when the diver can see some of them*, which is the half of M2n's choice that
            was always right. */}
        {region !== null && (
          <DiveMap
            ref={map}
            scheme={scheme}
            region={region}
            onRegionSettled={rememberCamera}
            onMoveStart={camera.moving}
            marks={marks}
            selected={selected}
            onSelect={pressMark}
            // A press beside the marks is for the map, so the sheet gives it back.
            onPressMap={() => setChosen(null)}
            showsUserLocation={granted}
            // Zoomed out, the map says where to dive (#158); a diver who wants only centres gets them.
            centresWait={shown.has('community')}
          />
        )}
        {chosenMark !== undefined && sheetFor(chosenMark)}
        {/* Last inside the region so nothing it overlaps can cover it back, exactly as on the
            Dives screen. */}
        <View style={styles.capsuleFloat}>
          <ActionCapsule scheme={scheme} actions={capsuleActions} />
        </View>
        <MapLayersSheet
          scheme={scheme}
          visible={layersOpen}
          rows={layerRows}
          onClose={() => setLayersOpen(false)}
        />
      </View>
    </View>
  );
}

/**
 * **The seam this task deliberately did not build** (§2.3: *"a GPS pin can be set from the map
 * or 'use my location'"*), recorded here rather than left as a gap someone rediscovers.
 *
 * Both halves of that sentence exist, on one page since #162: the map page the create page opens
 * (#30's, *Choose on map* until #162) sets a pin **from** the map, and its *Show where I am* is the
 * *use my location* half (the create page's *Use current position* from issue #19 until #162; M2l's
 * row on the dive form until #39 took the position off the dive). This map's own *Show where I am*
 * (#159) only looks: nothing it finds is kept.
 * The shape it wants is a `MapView` `onPress`, whose event carries the tapped `coordinate`, and
 * the honest place for it is the site-creation flow rather than this screen: a tap on THIS map
 * has a meaning already (it picks a mark, or off the marks it closes the sheet, #158), and a map that
 * sometimes moved a place's pin instead would be a control whose behaviour depends on what is open.
 *
 * So the seam is a *route*, not a mode: the creation screen pushes a picker map of its own,
 * with its own instruction line and its own confirm, and returns a point. Nothing in this file
 * or in `components/DiveMap.tsx` is in the way of that — `DiveMap` takes its marks and its
 * region as props and holds no opinion about what a tap on the surface means, so a picker can
 * render the same component with one mark and its own handler.
 */

type Assert<T extends true> = T;

/**
 * **`domain/mapFocus.ts`' three kinds of mark are `DiveMap`'s three, tied at compile time** (§4.1's
 * "derive, or tie"). That module restates the union because `domain/` does not import from
 * `components/`; a fourth kind of mark added to `MAP_MARK_KINDS` and not there — or the reverse —
 * fails `tsc` here instead of a focus resolving to a mark the map has no way to draw.
 */
export type FocusMarkKindsAreMapMarkKinds = Assert<
  [FocusMarkKind] extends [MapMarkKind] ? ([MapMarkKind] extends [FocusMarkKind] ? true : false) : false
>;
