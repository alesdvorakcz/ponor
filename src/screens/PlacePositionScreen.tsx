import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule } from '../components/ActionCapsule';
import { DiveMap, type DiveMapHandle } from '../components/DiveMap';
import { DroppedPinDrawing } from '../components/DroppedPin';
import { locateAction } from '../components/locateAction';
import { MapPickCard } from '../components/MapPickCard';
import { pickerMarks } from '../components/PickerMap';
import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { todayCalendarDate } from '../domain/datetime';
import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { movedFrom, onYourPosition, pickerMapOpening, preciseEnough, zoomTowards } from '../domain/pickerMap';
import { NO_REGION_NAMES, pickerMapPlaces, type PickerPlace, type PlaceKind } from '../domain/placePicker';
import { formatCoordinates, METADATA_SEPARATOR, NO_FIGURE, unnamedCenter, unnamedSite } from '../format/display';
import { positionRefusalSentence, roughPositionRefusalSentence } from '../format/positionRefusal';
import { useLocate } from '../hooks/useLocate';
import { useMapCamera } from '../hooks/useMapCamera';
import { useMapOpening } from '../hooks/useMapOpening';
import { t, useT } from '../i18n';
import { backToSites } from '../navigation/leaveScreen';
import { firstParam } from '../navigation/placePick';
import { completePositionPick, forgetPositionPick, positionPickRequest, type PositionPickRequest } from '../navigation/positionPick';
import { currentPosition } from '../platform/location';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **Where is the site? / Where is the centre?** (`/pick/position`, issue #30) — opened by the create
 * pages' *Set position* card or *Position* row (*Choose on map* until #162): a map with **the pin
 * held in its middle, and the map moving under it** (the owner's look B). The card always says where
 * the pin is, and *Use this position* hands that point back to the page
 * (`navigation/positionPick.ts`), which shows it in its *Position* row.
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
 *
 * **Where the phone is** (#162; since #159 the Map tab and the picker's map have the same control, and
 * `useLocate` holds its rules for all three). Since #162 this page is the one way a place gets its position,
 * so it shows where the diver is and takes them there:
 *
 * - **The dot** is drawn while location access is already granted, READ on opening, on a return to the
 *   app and when a browser says its switch was moved (`locationPermission`, `useForegroundReturn`,
 *   `useLocationAccessChange`, as the Map tab reads it), and from the moment a locate succeeds. Reading
 *   never asks: the page must not be what spends iOS's one permission sheet.
 * - ***Show where I am***, one glyph in a capsule at the level of *‹ Cancel*, is the diver's own
 *   act, so it may ask: `currentPosition()` as it is (precise, 20 s, the 100 m rule). While it
 *   looks the glyph is the ring and a second press does nothing (`CapsuleAction.running`, and the
 *   hook's guard for two taps before the ring is drawn). Found,
 *   the map flies to a single place's view of the fix (`zoomTowards`), which is precise enough, and
 *   the fix counts as the diver's choice, so *Use this position* is live there — unless the diver
 *   moved the map while the phone looked, when the map stays where they put it and the fix is only
 *   kept. Refused, the refusal's sentence stands in the page's note, over the opening's rough one,
 *   until a later fix, or, for a refusal about the permission, until a read finds access granted or the
 *   browser put back to asking; the map still moves by hand. Nothing locates on its own: opened on the
 *   page's pin, the map stays on it.
 * - **On the phone's position** — the pin within `ON_YOUR_POSITION_M` of the fix — the glyph stands
 *   on (`selected`) and the card's line ends in *· your position*. Only then does *Use this
 *   position* hand the fix's altitude back with the point (#31's offer on the form): further off,
 *   it would be the height of somewhere else. The fix is kept, so moving back turns both on again.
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
  const styles = useStyles(scheme);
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
  const place = (point: MapPoint, altitude?: number) => {
    if (leaving.current) return;
    leaving.current = true;
    // With no request there is no page waiting (`placePick.ts`), so the pin only leaves.
    if (request === null) backToSites();
    else completePositionPick(token, point, altitude);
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
  onPlace: (point: MapPoint, altitude?: number) => void;
}) {
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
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
  const stands = useMapCamera();
  const toCamera = useCallback(
    (region: MapRegion) => {
      stands.at(region);
      setCamera(region);
    },
    [stands],
  );
  const opened = opening.state === 'open' ? opening.region : null;
  const map = useRef<DiveMapHandle | null>(null);
  /**
   * ***Show where I am*** (#162, `useLocate`): a precise fix, since what this page finds may be stored.
   * The fix counts as the diver's choice of a point, so *Use this position* is live on it.
   */
  const { granted, fix, refusal, openingRefusal, locating, locate } = useLocate({
    find: currentPosition,
    camera: () => stands.now() ?? opened,
    go: (found) => {
      // The destination is recorded as the map is sent there, as the Map tab records its own moves:
      // the card says where the pin is going at once, and a press of *Use this position* during the
      // flight places the fix, not the point the map is leaving. The map's own report at the end of
      // the flight follows as any settle does.
      const to = zoomTowards(found);
      toCamera(to);
      map.current?.moveTo(to);
    },
    openingRefusal: opening.state === 'open' ? opening.refusal : null,
  });

  const shown = camera ?? opened;
  const precise = shown !== null && preciseEnough(shown);
  // **A point nobody chose is never placed** (final review): opened anywhere but on the page's own
  // pin — the places dived, or the rough location, which may be kilometres off — the camera's
  // centre is not the diver's choice until they have moved the map. The hint already says to move
  // it. A fix the diver asked for is their choice too (#162), and its view is precise enough.
  const chosen = start !== null || fix !== null || (camera !== null && opened !== null && movedFrom(opened, camera));
  const ready = precise && chosen;
  // **On the phone's own position** (#162): the pin within 50 m of the fix, on a map close enough to
  // place, since a far-out map's centre is nowhere in particular.
  const onYou = fix !== null && precise && shown !== null && onYourPosition(shown, fix);
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;

  const use = () => {
    if (shown === null || !ready) return;
    // The fix's altitude goes back only with a point on the fix: further off, it is the height of
    // somewhere else (#162, #31).
    onPlace({ latitude: shown.latitude, longitude: shown.longitude }, onYou ? fix?.altitude : undefined);
  };

  // While the phone answers, the ground and a word on it (review of PR #88): *Locating…*, so an
  // empty map could not stand for the whole timeout.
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
  // **The newest word about the phone** (#162): a locate's refusal replaces the opening's, which
  // was about a rough fix, and a found fix takes either away.
  const note =
    refusal !== null ? positionRefusalSentence(refusal) : openingRefusal !== null ? roughPositionRefusalSentence(openingRefusal) : null;
  return (
    <>
      {/* **At the level of *‹ Cancel*, at the end of the page's column** (the board): a layer as wide
          as the page, its top the page's own top inset — an absolute child stands against the
          page's edge, not inside its padding — holding the column the page's rows stand in, so on
          a wide window the capsule ends where they do (#143's `capsuleLayer`, as the Dives list
          has it). Neither takes a touch for itself, so *‹ Cancel* under the layer is still
          pressed. There is no capsule while the map is opening: no map to bring anywhere yet. */}
      <View style={[styles.capsuleLayer, { top: screenTopInset(insets.top) }]} pointerEvents="box-none">
        <View style={styles.capsuleColumn} pointerEvents="box-none">
          <ActionCapsule
            scheme={scheme}
            actions={[locateAction({ on: onYou, locating, onPress: locate })]}
          />
        </View>
      </View>
      <View style={styles.placePositionMap}>
        {note !== null && (
          <View style={styles.pickerNote}>
            <Text style={styles.pickerNoteText}>{note}</Text>
          </View>
        )}
        <View style={styles.pickerMap}>
          {/* The pin's tip must be the camera's centre, the point placed: Apple Maps centres the
              camera on what the home indicator leaves clear, so the map and its pin share a frame
              that ends above it, and the pin stands in that frame's middle. */}
          <View style={[styles.placePositionFrame, { bottom: insets.bottom }]}>
            <DiveMap
              ref={map}
              scheme={scheme}
              region={opening.region}
              onRegionSettled={toCamera}
              onMoveStart={stands.moving}
              marks={marks}
              selected={null}
              // Drawn so a duplicate is in sight; nothing to open here.
              onSelect={() => {}}
              showsUserLocation={granted}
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
            meta={
              precise && shown !== null
                ? (formatCoordinates(shown.latitude, shown.longitude) ?? NO_FIGURE) + (onYou ? METADATA_SEPARATOR + t('placing.yourPosition') : '')
                : t('placing.zoomIn')
            }
            action={t('placing.use')}
            onAction={use}
            disabled={!ready}
            bottomInset={insets.bottom}
          />
        </View>
      </View>
    </>
  );
}
