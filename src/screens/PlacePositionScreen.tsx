import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DiveMap } from '../components/DiveMap';
import { DroppedPinDrawing } from '../components/DroppedPin';
import { MapPickCard } from '../components/MapPickCard';
import { pickerMarks } from '../components/PickerMap';
import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { todayCalendarDate } from '../domain/datetime';
import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { movedFrom, pickerMapOpening, preciseEnough, zoomTowards } from '../domain/pickerMap';
import { NO_REGION_NAMES, pickerMapPlaces, type PickerPlace, type PlaceKind } from '../domain/placePicker';
import { formatCoordinates, unnamedCenter, unnamedSite } from '../format/display';
import { roughPositionRefusalSentence } from '../format/positionRefusal';
import { useMapOpening } from '../hooks/useMapOpening';
import { t, useT } from '../i18n';
import { backToSites } from '../navigation/leaveScreen';
import { firstParam } from '../navigation/placePick';
import { completePositionPick, forgetPositionPick, positionPickRequest, type PositionPickRequest } from '../navigation/positionPick';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { makeStyles, screenTopInset } from '../theme/styles';

/**
 * **Where is the site? / Where is the centre?** (`/pick/position`, issue #30) — *Choose on map* on
 * the create pages: a map with **the pin held in its middle, and the map moving under it** (the
 * owner's look B). The card always says where the pin is, and *Use this position* hands that
 * point back to the page (`navigation/positionPick.ts`), which shows it as *Pinned on the map*.
 *
 * **Every place already on the map is drawn**, so a duplicate is in sight before a second one is
 * made — and none of them opens anything here: this screen places a new place, it does not pick an
 * existing one (that is the picker's map).
 *
 * **It opens on the page's own pin** when the page holds one, at a single place's view; otherwise
 * on the places the diver has dived; otherwise it asks for the rough location, as the picker's map
 * does (`useMapOpening`). **Opened anywhere but on the page's pin, *Use this position* waits until
 * the map has been moved** (`movedFrom`): until then the pin is on a point nobody chose. **Too far
 * out to keep the point** (`preciseEnough`), *Use this position*
 * waits and the card says to zoom in: a pin placed on a map showing a country would be kilometres
 * off and look exact (M2l's 100 m rule).
 */
export default function PlacePositionScreen() {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = firstParam(params.token) ?? '';
  // Read once, as the picker reads its request: completing forgets it.
  const [request] = useState(() => positionPickRequest(token));
  // Leaving by swipe-back forgets the request exactly as `‹ Cancel` does.
  useEffect(() => () => forgetPositionPick(token), [token]);
  return (request?.kind ?? 'site') === 'site' ? (
    <SitePlacing token={token} request={request} />
  ) : (
    <CentrePlacing token={token} request={request} />
  );
}

interface PlacingSource {
  token: string;
  request: PositionPickRequest | null;
}

/** Each kind reads the one table it draws (#36's rule, as the pickers do). */
function SitePlacing({ token, request }: PlacingSource) {
  const { sites, resolved } = useDiveSites();
  return <PlacingPage kind="site" token={token} request={request} places={sites} placesRead={resolved} />;
}

function CentrePlacing({ token, request }: PlacingSource) {
  const { centers, resolved } = useDiveCenters();
  return <PlacingPage kind="center" token={token} request={request} places={centers} placesRead={resolved} />;
}

function PlacingPage({
  kind,
  token,
  request,
  places,
  placesRead,
}: PlacingSource & { kind: PlaceKind; places: readonly PickerPlace[]; placesRead: boolean }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const { dives, resolved: divesRead } = useDives();
  const { session } = useAuthSession();
  const signedIn = session !== null;
  const userId = session?.user.id ?? null;
  // The marks' cards read as the picker's rows, *Dived here* counting dives that have happened.
  const today = todayCalendarDate();
  const mapped = useMemo(
    () =>
      pickerMapPlaces({
        kind,
        places,
        dives,
        query: '',
        selectedId: null,
        selectedName: null,
        near: null,
        showAllNear: false,
        nearSite: null,
        viewer: { signedIn, userId },
        today,
        // Nothing is typed on this page, so nothing is found by a region's name.
        foldedRegionNames: NO_REGION_NAMES,
      }),
    [kind, places, dives, signedIn, userId, today],
  );

  // **The first way off wins** (the picker's rule): `‹ Cancel` and *Use this position* each claim
  // this before acting, so neither can follow the other off the screen.
  //
  // With nothing under the page (a browser's reload, #177) it leaves for the sites: the request that
  // said which kind it was went with the page that made it, and this one asks *Where is the site?*.
  const leaving = useRef(false);
  const leave = () => {
    if (leaving.current) return;
    leaving.current = true;
    forgetPositionPick(token);
    backToSites();
  };
  const place = (point: MapPoint) => {
    if (leaving.current) return;
    leaving.current = true;
    // With no request there is no page waiting (`placePick.ts`), so the pin only leaves.
    if (request === null) backToSites();
    else completePositionPick(token, point);
  };

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <Pressable style={pressedStyle(styles, 'dim', styles.pickerBack)} onPress={leave} accessibilityRole="button" accessibilityLabel={t('picker.leave')}>
        <Text style={styles.pickerBackLabel}>{t('back.cancel')}</Text>
      </Pressable>
      <Text style={styles.pickerHeading} accessibilityRole="header">
        {t(kind === 'site' ? 'placing.titleSite' : 'placing.titleCenter')}
      </Text>
      {/* The opening rule reads the places dived, so the map waits for the reads to answer. */}
      {placesRead && divesRead ? (
        <PlacingMap kind={kind} request={request} mapped={mapped} onPlace={place} />
      ) : (
        <View style={styles.placePositionMap} />
      )}
    </View>
  );
}

function PlacingMap({
  kind,
  request,
  mapped,
  onPlace,
}: {
  kind: PlaceKind;
  request: PositionPickRequest | null;
  mapped: ReturnType<typeof pickerMapPlaces>;
  onPlace: (point: MapPoint) => void;
}) {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const marks = useMemo(() => pickerMarks(kind, mapped), [kind, mapped]);
  const start = request?.start ?? null;
  const { opening } = useMapOpening({
    rule:
      start !== null
        ? zoomTowards(start)
        : pickerMapOpening({
            chosen: null,
            fix: null,
            selected: null,
            anchor: null,
            dived: mapped.filter((place) => place.group === 'dived').map((place) => place.point),
          }),
    every: () => mapped.map((place) => place.point),
  });
  // Where the map came to rest: the pin's point. Until it reports, where it opened.
  const [camera, setCamera] = useState<MapRegion | null>(null);
  const opened = opening.state === 'open' ? opening.region : null;
  const shown = camera ?? opened;
  const precise = shown !== null && preciseEnough(shown);
  // **A point nobody chose is never placed** (final review): opened anywhere but on the page's own
  // pin — the places dived, or the rough location, which may be kilometres off — the camera's
  // centre is not the diver's choice until they have moved the map. The hint already says to move
  // it.
  const chosen = start !== null || (camera !== null && opened !== null && movedFrom(opened, camera));
  const ready = precise && chosen;
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;

  const use = () => {
    if (shown === null || !ready) return;
    onPlace({ latitude: shown.latitude, longitude: shown.longitude });
  };

  // While the phone answers, the ground and a word on it (review of PR #88), the word *Use current
  // position* says for the same wait: an empty map could otherwise stand for the whole timeout.
  if (opening.state !== 'open') {
    return (
      <View style={styles.placePositionMap}>
        <View style={styles.pickerMapHintRow} pointerEvents="none">
          <View style={styles.pickerMapHint}>
            <Text style={styles.pickerMapHintText}>{t('picker.locating')}</Text>
          </View>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.placePositionMap}>
      {opening.refusal !== null && (
        <View style={styles.pickerNote}>
          <Text style={styles.pickerNoteText}>{roughPositionRefusalSentence(opening.refusal)}</Text>
        </View>
      )}
      <View style={styles.pickerMap}>
        {/* The pin's tip must be the camera's centre, the point placed: Apple Maps centres the
            camera on what the home indicator leaves clear, so the map and its pin share a frame
            that ends above it, and the pin stands in that frame's middle. */}
        <View style={[styles.placePositionFrame, { bottom: insets.bottom }]}>
          <DiveMap
            scheme={scheme}
            region={opening.region}
            onRegionSettled={setCamera}
            marks={marks}
            selected={null}
            // Drawn so a duplicate is in sight; nothing to open here.
            onSelect={() => {}}
            showsUserLocation={false}
          />
          <View style={styles.placePositionPin} pointerEvents="none">
            <DroppedPinDrawing scheme={scheme} />
          </View>
        </View>
        <View style={styles.pickerMapHintRow} pointerEvents="none">
          <View style={styles.pickerMapHint}>
            <Text style={styles.pickerMapHintText}>{t(kind === 'site' ? 'placing.hintSite' : 'placing.hintCenter')}</Text>
          </View>
        </View>
        <MapPickCard
          scheme={scheme}
          name={request?.name !== undefined && request.name !== '' ? request.name : unnamed()}
          meta={precise && shown !== null ? formatCoordinates(shown.latitude, shown.longitude) : t('placing.zoomIn')}
          action={t('placing.use')}
          onAction={use}
          disabled={!ready}
          bottomInset={insets.bottom}
        />
      </View>
    </View>
  );
}
