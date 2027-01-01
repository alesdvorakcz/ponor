import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule } from '../components/ActionCapsule';
import { CatalogueDownloadNotice } from '../components/CatalogueDownloadNotice';
import { locateAction } from '../components/locateAction';
import { PickerMap, type PickerMapHandle } from '../components/PickerMap';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSiteRead } from '../db/useDiveSite';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { todayCalendarDate } from '../domain/datetime';
import { catalogueUnreadable } from '../domain/logbook';
import { centredOn } from '../domain/mapOpening';
import { pointOf, type MapPoint, type MapRegion } from '../domain/mapSites';
import { needsPosition, pickerMapOpening, zoomTowards } from '../domain/pickerMap';
import {
  NEAR_ME_RADIUS_KM,
  NO_REGION_NAMES,
  pickerMapPlaces,
  type PickerPlace,
  type PickerRow,
  type PlaceKind,
} from '../domain/placePicker';
import { type PickerWording } from '../format/display';
import { roughPositionRefusalSentence } from '../format/positionRefusal';
import { useLocate } from '../hooks/useLocate';
import { useMapCamera } from '../hooks/useMapCamera';
import { useMapOpening } from '../hooks/useMapOpening';
import { t, useT } from '../i18n';
import { backToDives } from '../navigation/leaveScreen';
import { completePlacePick, depthParam, firstParam, placePickRequest, type PlacePickRequest } from '../navigation/placePick';
import { freshRoughPosition, grantedPosition } from '../platform/location';
import { locationPermission } from '../platform/locationPermission';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * How many screens a pick from this page closes when its opener said nothing (#161's `depth`): itself
 * and the list under it. What it pushes for the same pick stands one deeper.
 */
const MAP_PAGE_DEPTH = 2;

/**
 * A place's own page, opened from a mark's card with the form's token as `pick`, so the page offers
 * *Use this site* / *Use this centre*, and one screen deeper than this one, so that pick closes this
 * page and the list too. Checked by typed routes.
 */
function placePageHref(kind: PlaceKind, id: string, token: string, depth: number): Href {
  return {
    pathname: kind === 'site' ? '/site/[id]' : '/center/[id]',
    params: { id, pick: token, depth: String(depth + 1) },
  };
}

/**
 * The create page opened on a dropped pin, one screen deeper than this one. The point goes to five
 * decimals, the app's coordinates' precision (`formatCoordinates`), about a metre, and the page opens on
 * it (`pointFromParams`). The name is blank: this page has no search to have typed one in. Checked by
 * typed routes.
 */
function newPlaceAtHref(kind: PlaceKind, token: string, at: MapPoint, depth: number): Href {
  return {
    pathname: kind === 'site' ? '/site/new' : '/center/new',
    params: {
      token,
      name: '',
      latitude: at.latitude.toFixed(5),
      longitude: at.longitude.toFixed(5),
      depth: String(depth + 1),
    },
  };
}

/**
 * **Where the diver is, read only where Ponor may already know it.** The standing answer is read
 * (`locationPermission`, which never raises a sheet), and only a grant takes a fix (`grantedPosition`,
 * 2 s at most). Anything else is no position, and the opening rule goes on without one.
 */
async function quietPosition(): Promise<MapPoint | null> {
  try {
    return (await locationPermission()) === 'granted' ? await grantedPosition() : null;
  } catch {
    return null;
  }
}

/**
 * **Choose on the map** (`/pick/site/map`, `/pick/center/map`; issue #161) — the picker's map as a
 * page of its own, pushed over the list by its first row, or by a place card's *Show on map ›* with
 * that place as `chosen`. The placing page's grammar (`PlacePositionScreen`): `‹ Back`, the heading,
 * and the map to the bottom of the display. **There is no search**: a name is found in the list and a
 * place by where it is, and *Show on map ›* joins the two.
 *
 * ── What it draws, and where it opens ──────────────────────────────────────────────────────────
 *
 * Every place with a position (`pickerMapPlaces` with nothing typed), each mark's card reading as
 * that place's list row would (`PickerMap`). It opens where `pickerMapOpening` says: on the place the
 * card asked to see, with its card up; else on the place the field holds; else, for a centre, on the
 * dive's site; else on where the diver is; else framing the places dived; else it asks.
 *
 * **Where the diver is is read last, and only when nothing before it answers** (`needsPosition`): a
 * held place beats it, so an old dive edited at home opens on its site, not on home. Read, it is read
 * without asking (`quietPosition`). **The one ask is the rule's own** (`useMapOpening`), when there is
 * nothing at all to frame — the diver's own press on *Choose on the map* brought them here, as their
 * press on the old *Map* pill did (#30, the owner's call). Nothing about the position is kept.
 *
 * **Nothing is decided before the logbook has answered** (carried from the *Map* pill, review of PR
 * #88): until the catalogue and the dives are read, both are `[]`, and the rule would take "nothing to
 * frame" for the truth and ask for the location — the permission sheet, on a first run — instead of
 * opening on the places dived. The centre map waits for the dive's site as well, for the same reason.
 * Until then, and while any position is out, the page shows the map's ground, which says *Locating…*
 * while the rule's ask is out. An answer that lands after the page has gone opens nothing, and above
 * all asks nothing.
 *
 * ── The ways off ────────────────────────────────────────────────────────────────────────────────
 *
 * A mark's *Use this site* completes the form's request (`completePlacePick`), closing this page and
 * the list under it (`depth`, 2 unless the opener said more). *See its page ›* and a pin's *Create a
 * site here* push the place's page and the create page one deeper, and each completes the same request
 * itself. **`‹ Back` and the swipe return to the list and forget nothing**: the list underneath still
 * holds the pick, with its query, its *Show all* and its fix, and it is the list's own leaving that
 * forgets the token. The first way off wins, as on the list (`once`), and the claim is released when
 * the page is focused again, since every push here can come back.
 */
export default function PlacePickerMapScreen({ kind }: { kind: PlaceKind }) {
  const params = useLocalSearchParams<{
    token?: string | string[];
    chosen?: string | string[];
    depth?: string | string[];
  }>();
  const token = firstParam(params.token) ?? '';
  const chosen = firstParam(params.chosen) ?? null;
  const depth = depthParam(params.depth, MAP_PAGE_DEPTH);
  // Read once, as the list reads it: completing the request forgets it.
  const [request] = useState(() => placePickRequest(token));
  const source = { token, request, chosen, depth };
  return kind === 'site' ? <SiteMap {...source} /> : <CentreMap {...source} />;
}

interface MapSource {
  token: string;
  request: PlacePickRequest | null;
  /** The place a card's *Show on map ›* asked to see, by id; null from the list's row. */
  chosen: string | null;
  /** How many screens a pick from this page closes. */
  depth: number;
}

/** The site map's reads: the sites table, and nothing of the centres' (#36). */
function SiteMap(source: MapSource) {
  const { sites, resolved, error } = useDiveSites();
  return (
    <MapPage kind="site" {...source} places={sites} catalogue={{ resolved, error }} anchor={{ point: null, read: true }} />
  );
}

/**
 * The centre map's reads: the centres table, and the dive's one site by id, which it opens on (#36).
 * **The site is waited for** when the dive has one: its read answers on its own, on the web after the
 * centres' at times, and the map opens once. A site that is gone or has no position answers no point,
 * and the rule moves on.
 */
function CentreMap(source: MapSource) {
  const { centers, resolved, error } = useDiveCenters();
  const siteId = source.request?.dive.siteId ?? null;
  const pairedSite = useDiveSiteRead(siteId);
  const point = useMemo(() => (pairedSite.site === null ? null : pointOf(pairedSite.site)), [pairedSite.site]);
  const read = siteId === null || pairedSite.resolved;
  const anchor = useMemo(() => ({ point, read }), [point, read]);
  return <MapPage kind="center" {...source} places={centers} catalogue={{ resolved, error }} anchor={anchor} />;
}

interface MapPageProps extends MapSource {
  kind: PlaceKind;
  /** The table this page draws, live. */
  places: readonly PickerPlace[];
  /** That table's read state. */
  catalogue: { resolved: boolean; error: Error | undefined };
  /** The centre map's dive site — its position, or null for none or for sites — and whether it has
   * been read, which a site map's and a dive with no site's always has. */
  anchor: { point: MapPoint | null; read: boolean };
}

function MapPage({ kind, token, request, chosen, depth, places, catalogue, anchor: site }: MapPageProps) {
  const anchor = site.point;
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const units = useUnitSystem();
  const { dives, resolved: divesResolved } = useDives();
  const { session } = useAuthSession();
  const download = useCatalogueDownload();
  const signedIn = session !== null;
  const userId = session?.user.id ?? null;
  const selectedId = request?.selected?.id ?? null;
  const selectedName = request?.selected?.name ?? null;
  // The dive under edit is not history (the list's rule, DiveFormScreen.tsx's `history`), so a mark's
  // card counts what the list's row counts.
  const editingId = request?.dive.diveId ?? null;
  const history = useMemo(
    () => (editingId === null ? dives : dives.filter((d) => d.id !== editingId)),
    [dives, editingId],
  );
  // *Dived here* counts only dives that have happened, read per render as the list reads it.
  const today = todayCalendarDate();
  const mapped = useMemo(
    () =>
      pickerMapPlaces({
        kind,
        places,
        dives: history,
        query: '',
        selectedId,
        selectedName,
        near: null,
        showAllNear: false,
        nearSite: anchor,
        viewer: { signedIn, userId },
        today,
        // Nothing is typed on this page, so nothing is found by a region's name.
        foldedRegionNames: NO_REGION_NAMES,
      }),
    [kind, places, history, selectedId, selectedName, anchor, signedIn, userId, today],
  );
  // A mark's card reads as a *Dived here* or *Other* row, which name neither a site nor a radius.
  const wording: PickerWording = { siteName: '', nearRadiusKm: NEAR_ME_RADIUS_KM, system: units };

  const { opening, open } = useMapOpening();
  const readsAnswered = catalogue.resolved && divesResolved && site.read;
  // Whether the page is still here when a position comes back: a late answer must not open the map,
  // and must not ask (`open('ask')` would reach the system sheet on a page the diver has left).
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // The rule runs once, on the reads' first answer; a live read landing later moves no camera.
  const opened = useRef(false);
  useEffect(() => {
    if (!readsAnswered || opened.current) return;
    opened.current = true;
    const pointFor = (id: string | null) =>
      id === null ? null : (mapped.find((place) => place.row.id === id)?.point ?? null);
    const input = {
      chosen: pointFor(chosen),
      // The mark the list marks, by the same rule: a carried name-only value holds its place too.
      selected: mapped.find((place) => place.row.selected)?.point ?? null,
      anchor,
      dived: mapped.filter((place) => place.group === 'dived').map((place) => place.point),
    };
    const every = () => mapped.map((place) => place.point);
    void (async () => {
      const fix = needsPosition(input) ? await quietPosition() : null;
      if (!alive.current) return;
      open(pickerMapOpening({ ...input, fix }), every, fix);
    })();
  }, [readsAnswered, mapped, chosen, anchor, open]);

  /**
   * ***Show where I am*** (#159), the placing page's control on the map a place is picked from. To one
   * place's view, which is where this page opens when it knows where the diver is (#161), and close enough
   * to drop a pin. A rough fix, since nothing here is stored, and a fresh one, since the view is two
   * kilometres across: the rest of the rules are `useLocate`'s.
   */
  const pickerMap = useRef<PickerMapHandle | null>(null);
  const [camera, setCamera] = useState<MapRegion | null>(null);
  const stands = useMapCamera();
  const toCamera = useCallback(
    (region: MapRegion) => {
      stands.at(region);
      setCamera(region);
    },
    [stands],
  );
  const { granted, here, refusal, openingRefusal, locating, locate, touched } = useLocate({
    find: freshRoughPosition,
    camera: stands.now,
    // A nudge is not going elsewhere, and neither is a browser's window being resized.
    moved: (from, to) => !centredOn(to, from),
    go: (found) => pickerMap.current?.goTo(zoomTowards(found)),
    opened: opening.state === 'open' ? opening.around : null,
    openingRefusal: opening.state === 'open' ? opening.refusal : null,
  });
  const onDiver = granted && here !== null && camera !== null && centredOn(camera, here);

  // **The first way off wins** (the list's rule): a second *Use* would be nothing to the registry, but
  // a push or `‹ Back` landing while a pick's dismiss is under way would not be. Released on focus:
  // `‹ Back` on a page this one pushed comes back here, and the diver may still pick.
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
  // With nothing under the page (a browser's reload, #177) it leaves for the dives, as the list does.
  const back = () => once(backToDives);
  // With no request there is no form waiting (`placePick.ts`), so a pick only leaves, as the list's does.
  const pick = (row: PickerRow) =>
    once(() => {
      if (request === null) backToDives();
      else completePlacePick(token, { id: row.id, name: row.name ?? '' }, depth);
    });
  // Each comes back to this map, with the card it left from still up: not to one a late fix has moved.
  const openPage = (row: PickerRow) =>
    once(() => {
      touched();
      router.push(placePageHref(kind, row.id, token, depth));
    });
  const createAt = (point: MapPoint) =>
    once(() => {
      touched();
      router.push(newPlaceAtHref(kind, token, point, depth));
    });

  // What stands over the map: a catalogue that could not be read leaves it empty, and without the
  // reason a diver would drop a pin for a place that is there; and why the location was refused, the
  // newest word only: a press's over the opening's, when the rule asked and the map opened zoomed out.
  // **The first download of the catalogue leaves it empty the same way** while it runs, and once it has
  // failed (#106), so the page says so in the list's words, with the list's card for the failure.
  const notes: string[] = [];
  if (catalogue.error !== undefined) notes.push(catalogueUnreadable());
  else if (download === 'running') notes.push(t('map.downloading'));
  const downloadFailed = catalogue.error === undefined && download === 'failed';
  const refused = refusal ?? openingRefusal;
  if (refused !== null) notes.push(roughPositionRefusalSentence(refused));

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <Pressable
        style={pressedStyle(styles, 'dim', styles.pickerBack)}
        onPress={back}
        accessibilityRole="button"
        accessibilityLabel={t('back.anyLabel')}
      >
        <Text style={styles.pickerBackLabel}>{t('back.any')}</Text>
      </Pressable>
      {/* At the level of *‹ Back*, at the end of the page's column, letting a touch beside it through:
          the placing page's capsule, and like there none before there is a map to bring anywhere. */}
      {opening.state === 'open' && (
        <View style={[styles.capsuleLayer, { top: screenTopInset(insets.top) }]} pointerEvents="box-none">
          <View style={styles.capsuleColumn} pointerEvents="box-none">
            <ActionCapsule scheme={scheme} actions={[locateAction({ on: onDiver, locating, onPress: locate })]} />
          </View>
        </View>
      )}
      <Text style={styles.pickerHeading} accessibilityRole="header">
        {t('picker.mapRow')}
      </Text>
      {downloadFailed && (
        <View style={styles.pageColumn}>
          <CatalogueDownloadNotice scheme={scheme} leading />
        </View>
      )}
      {notes.map((note) => (
        <View key={note} style={styles.pickerNote}>
          <Text style={styles.pickerNoteText}>{note}</Text>
        </View>
      ))}
      {opening.state === 'open' ? (
        <PickerMap
          ref={pickerMap}
          kind={kind}
          scheme={scheme}
          places={mapped}
          region={opening.region}
          initialChosen={chosen}
          wording={wording}
          onUse={pick}
          onPage={openPage}
          onCreateAt={createAt}
          bottomInset={insets.bottom}
          showsUserLocation={granted}
          onCamera={toCamera}
          onMoveStart={stands.moving}
          onTouched={touched}
        />
      ) : (
        // The map's ground while the reads, a position or the phone's answer are out. **While the rule
        // asks, the ground says *Locating…*** in the map's hint pill, the placing page's word for the
        // same wait (review of PR #88): iOS's sheet and then a fix of up to ten seconds, and an empty
        // ground for all of it would look like a page that failed. The reads and a granted position
        // say nothing: they ask the diver nothing, and a granted fix is two seconds at most.
        <View style={styles.pickerMap}>
          {opening.state === 'asking' && (
            <View style={styles.pickerMapHintRow} pointerEvents="none">
              <View style={styles.pickerMapHint}>
                <Text style={styles.pickerMapHintText}>{t('picker.locating')}</Text>
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}
