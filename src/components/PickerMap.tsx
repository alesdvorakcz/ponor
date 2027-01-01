import { useIsFocused } from 'expo-router';
import { useCallback, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { Text, View } from 'react-native';

import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { preciseEnough, zoomTowards } from '../domain/pickerMap';
import { type PickerMapPlace, type PickerRow, type PlaceKind } from '../domain/placePicker';
import {
  formatCenterMarkLabel,
  formatCoordinates,
  formatDiveMarkLabel,
  formatPickerMeta,
  formatSiteMarkLabel,
  unnamedCenter,
  unnamedSite,
  type PickerWording,
} from '../format/display';
import { useDismiss } from '../hooks/useDismiss';
import { t } from '../i18n';
import { useStyles } from '../theme/useStyles';
import { type ColorScheme } from '../theme/tokens';
import { DiveMap, type DiveMapHandle, type MapMark, type MapMarkKind } from './DiveMap';
import { MapPickCard } from './MapPickCard';

/**
 * How far down its view a chosen place may sit before the card would cover it: below this share
 * of the visible latitude, the camera moves the place up to a quarter of the way down — the Map
 * tab's own rule for a place a sheet will open over (`SHEET_CLEARANCE`, domain/mapFocus.ts).
 */
const CARD_REACH = 0.6;
const CLEARANCE = 0.25;

/** Where the camera goes so `point` stands clear of the card, or null when it already does. */
function clearOfCard(camera: MapRegion, point: MapPoint): MapRegion | null {
  const north = camera.latitude + camera.latitudeDelta / 2;
  return (north - point.latitude) / camera.latitudeDelta > CARD_REACH
    ? { ...camera, latitude: point.latitude - camera.latitudeDelta * CLEARANCE }
    : null;
}

/** Which mark a place is: the diver's own dived site carries its count; a centre is the square. */
function kindOf(kind: PlaceKind, place: PickerMapPlace): MapMarkKind {
  if (kind === 'center') return 'centers';
  return place.row.dived !== null ? 'mine' : 'community';
}

/**
 * **The marks a picker's map draws for `places`** — shared with the placing screen (#30), which
 * draws the same marks so a duplicate is in sight while a new place is placed.
 */
export function pickerMarks(kind: PlaceKind, places: readonly PickerMapPlace[]): MapMark[] {
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
  return places.map((place) => markOf(kind, place, unnamed));
}

function markOf(kind: PlaceKind, place: PickerMapPlace, unnamed: () => string): MapMark {
  const { row, point } = place;
  const name = row.name ?? unnamed();
  const ref = { key: row.id, name, point };
  switch (kindOf(kind, place)) {
    case 'mine':
      return { ...ref, kind: 'mine', badge: String(row.dived?.dives ?? 0), label: formatDiveMarkLabel(name, row.dived?.dives ?? 0) };
    case 'centers':
      return { ...ref, kind: 'centers', dived: row.dived !== null, label: formatCenterMarkLabel(name) };
    case 'community':
      return { ...ref, kind: 'community', label: formatSiteMarkLabel(name) };
  }
}

/** What the page may ask of the map. */
export interface PickerMapHandle {
  goTo: (region: MapRegion) => void;
}

/**
 * **The picker's map** (issue #30) — the map page's (`PlacePickerMapScreen`, #161), which the site and
 * centre pickers open from their list's *Choose on the map* row and a card's *Show on map ›*.
 *
 * It draws `places` (`pickerMapPlaces`, domain/placePicker.ts: every place with a position) as #84's
 * marks: a site the diver has dived as the ink pill with its count, any other site hollow, a centre
 * as the square, filled when the diver has dived with it. **Choosing a mark** grows it (DiveMap's
 * chosen state) and puts its card up: the name, the line its list row would carry with nothing typed
 * (`formatPickerMeta`, so a mark and a row can never describe a place two ways), its description,
 * *See its page ›* and *Use this site* / *Use this centre*, which the screen turns into the same pick
 * the list's card makes. There is no *Show on map ›*: the diver is on the map.
 *
 * **It opens on `initialChosen`'s card** when the list's card asked to see that place, with the camera
 * clear of the card by the same rule a tap on a mark follows (`CARD_REACH`). **Nothing typed moves
 * it** (#161): the page has no search, because a name is found in the list and a place by where it is.
 *
 * **A tap on the water drops a pin** (the owner's look A) and its card offers *Create a site here*,
 * which the screen turns into the create page opened on that point. A second tap moves the pin;
 * choosing a mark puts it away. **Too far out to keep the point** (`preciseEnough`), the tap flies
 * the camera in on it instead, and the hint says so: a pin dropped on a map showing a country
 * would be kilometres off and look exact (M2l's 100 m rule).
 *
 * **Android's Back and a browser's Esc put a card away** — a mark's or a pin's, the pin with it —
 * before they would leave the page, as the list's card does (`PlaceCardOverlay`): a card is this
 * map's own state, which the router knows nothing of. Both are heard only while a card is up and the
 * map's page is the one on screen. The card stays up under a page pushed from it (*See its page*,
 * *Create a site here*), with this page mounted beneath, and a listener kept there would be asked
 * first and shut a card nobody can see while the page on screen did not move.
 *
 * **The page's *Show where I am* moves it through the handle** (#159): the page owns the capsule and the
 * note over the map, and the map tells it where it stands (`onCamera`). An open card goes with the move,
 * and a dropped pin with its card, since neither would be about what the map then shows.
 */
export function PickerMap({
  ref,
  kind,
  scheme,
  places,
  region,
  initialChosen = null,
  wording,
  onUse,
  onPage,
  onCreateAt,
  bottomInset,
  showsUserLocation,
  onCamera,
  onMoveStart,
  onTouched,
}: {
  ref?: Ref<PickerMapHandle>;
  kind: PlaceKind;
  scheme: ColorScheme;
  places: readonly PickerMapPlace[];
  /** Where the map opens — read once, as `DiveMap`'s `region` is. */
  region: MapRegion;
  /** The place whose card is up as the map opens (a card's *Show on map ›*) — read once. */
  initialChosen?: string | null;
  wording: PickerWording;
  onUse: (row: PickerRow) => void;
  /** A place card's *See its page ›*. */
  onPage: (row: PickerRow) => void;
  /** *Create a site here* on a dropped pin. */
  onCreateAt: (point: MapPoint) => void;
  bottomInset: number;
  /** Whether the phone's dot is drawn: the page's word, from a read and never an ask. */
  showsUserLocation: boolean;
  /** Where the map stands: as it opens, as it comes to rest, and as it is sent somewhere. */
  onCamera: (region: MapRegion) => void;
  onMoveStart: () => void;
  /** A mark or the water pressed: the diver has gone on to something on this map. */
  onTouched: () => void;
}) {
  const styles = useStyles(scheme);
  const map = useRef<DiveMapHandle | null>(null);
  // Where the map opens, and on whose card: `region`, moved clear of the card when one is up from the
  // start. Read once, as `region` is, so a place that lands later opens no card.
  const [start] = useState((): { region: MapRegion; chosen: string | null } => {
    const first = places.find((place) => place.row.id === initialChosen);
    return first === undefined
      ? { region, chosen: null }
      : { region: clearOfCard(region, first.point) ?? region, chosen: first.row.id };
  });
  const [camera, setCameraHere] = useState<MapRegion>(start.region);
  const setCamera = useCallback(
    (region: MapRegion) => {
      setCameraHere(region);
      onCamera(region);
    },
    [onCamera],
  );
  const [chosen, setChosen] = useState<string | null>(start.chosen);
  const [pin, setPin] = useState<MapPoint | null>(null);
  // A move this map asks for is where the camera is from then on: a real map reports it when the
  // flight ends, and nothing here should judge precision from where the camera was before it.
  const moveTo = (to: MapRegion) => {
    setCamera(to);
    map.current?.moveTo(to);
  };
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
  const marks = useMemo(() => pickerMarks(kind, places), [kind, places]);
  // Derived, not stored: a chosen place the live read has since dropped simply has no card.
  const chosenPlace = chosen === null ? null : (places.find((place) => place.row.id === chosen) ?? null);
  // Whichever card is up; the pin and a chosen mark never stand together. Steady, so the listeners
  // keep their place while a card is open (`useDismiss`).
  const closeCard = useCallback(() => {
    setPin(null);
    setChosen(null);
  }, []);
  useDismiss(useIsFocused() && (pin !== null || chosenPlace !== null), closeCard);

  useImperativeHandle(ref, () => ({
    goTo: (region) => {
      closeCard();
      moveTo(region);
    },
  }));

  /** Brings `point` clear of the card when the card would stand over it. */
  const bringClear = (point: MapPoint) => {
    const to = clearOfCard(camera, point);
    if (to !== null) moveTo(to);
  };

  const choose = (mark: MapMark) => {
    onTouched();
    setChosen(mark.key);
    setPin(null);
    bringClear(mark.point);
  };

  const pressWater = (point: MapPoint) => {
    onTouched();
    if (!preciseEnough(camera)) {
      moveTo(zoomTowards(point));
      return;
    }
    setPin(point);
    setChosen(null);
    bringClear(point);
  };

  return (
    <View style={styles.pickerMap}>
      <DiveMap
        ref={map}
        scheme={scheme}
        region={start.region}
        onRegionSettled={setCamera}
        onMoveStart={onMoveStart}
        marks={marks}
        selected={chosenPlace === null ? null : { kind: kindOf(kind, chosenPlace), key: chosenPlace.row.id }}
        onSelect={choose}
        showsUserLocation={showsUserLocation}
        onPressMap={pressWater}
        pin={pin}
      />
      {pin !== null ? (
        <MapPickCard
          scheme={scheme}
          name={t(kind === 'site' ? 'picker.newSiteHere' : 'picker.newCenterHere')}
          meta={formatCoordinates(pin.latitude, pin.longitude)}
          action={t(kind === 'site' ? 'picker.createSiteHere' : 'picker.createCenterHere')}
          onAction={() => onCreateAt(pin)}
          onClose={() => setPin(null)}
          bottomInset={bottomInset}
        />
      ) : chosenPlace === null ? (
        <View style={styles.pickerMapHintRow} pointerEvents="none">
          <View style={styles.pickerMapHint}>
            <Text style={styles.pickerMapHintText}>{t(preciseEnough(camera) ? 'picker.mapHint' : 'picker.mapHintFar')}</Text>
          </View>
        </View>
      ) : (
        <MapPickCard
          scheme={scheme}
          name={chosenPlace.row.name ?? unnamed()}
          meta={formatPickerMeta(chosenPlace.row, chosenPlace.group, kind, wording)}
          description={chosenPlace.row.description}
          onPage={() => onPage(chosenPlace.row)}
          action={t(kind === 'site' ? 'site.useThisSite' : 'picker.useThisCenter')}
          onAction={() => onUse(chosenPlace.row)}
          onClose={() => setChosen(null)}
          bottomInset={bottomInset}
        />
      )}
    </View>
  );
}
