import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { regionFor, type MapPoint, type MapRegion } from '../domain/mapSites';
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
import { t } from '../i18n';
import { makeStyles } from '../theme/styles';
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

/**
 * **The picker's map** (issue #30) — what the site and centre pickers show under their search
 * while *Map* is on, in place of the list.
 *
 * It draws `places` (`pickerMapPlaces`, domain/placePicker.ts: every place the search finds that
 * has a position) as #84's marks: a site the diver has dived as the ink pill with its count, any
 * other site hollow, a centre as the square, filled when the diver has dived with it. **Choosing a
 * mark** grows it (DiveMap's chosen state) and puts its card up: the name, the line its list row
 * would carry (`formatPickerMeta`, so a mark and a row can never describe a place two ways) and
 * *Use this site* / *Use this centre*, which the screen turns into the same pick a row makes.
 *
 * **The map follows the search**, and *Near me*: a new query moves the camera to frame what it
 * found, a fix that lands while the map is open moves it to the diver, and a mark the search has
 * taken off the map takes its card with it — a card for a place the map no longer shows would
 * offer to pick something the diver cannot see.
 *
 * **A tap on the water drops a pin** (the owner's look A) and its card offers *Create a site here*,
 * which the screen turns into the create page opened on that point. A second tap moves the pin;
 * choosing a mark puts it away. **Too far out to keep the point** (`preciseEnough`), the tap flies
 * the camera in on it instead, and the hint says so: a pin dropped on a map showing a country
 * would be kilometres off and look exact (M2l's 100 m rule).
 */
export function PickerMap({
  kind,
  scheme,
  places,
  region,
  query,
  near,
  wording,
  onUse,
  onCreateAt,
  bottomInset,
}: {
  kind: PlaceKind;
  scheme: ColorScheme;
  places: readonly PickerMapPlace[];
  /** Where the map opens — read once, as `DiveMap`'s `region` is. */
  region: MapRegion;
  /** The search, so the camera can move when it changes. */
  query: string;
  /** *Near me*'s fix, so the camera can go to the diver when one lands while the map is open. */
  near: MapPoint | null;
  wording: PickerWording;
  onUse: (row: PickerRow) => void;
  /** *Create a site here* on a dropped pin. */
  onCreateAt: (point: MapPoint) => void;
  bottomInset: number;
}) {
  const styles = makeStyles(scheme);
  const map = useRef<DiveMapHandle | null>(null);
  const [camera, setCamera] = useState<MapRegion>(region);
  const [chosen, setChosen] = useState<string | null>(null);
  const [pin, setPin] = useState<MapPoint | null>(null);
  // A move this map asks for is where the camera is from then on: a real map reports it when the
  // flight ends, and nothing here should judge precision from where the camera was before it.
  const moveTo = (to: MapRegion) => {
    setCamera(to);
    map.current?.moveTo(to);
  };
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
  const marks = useMemo(() => pickerMarks(kind, places), [kind, places]);
  // Derived, not stored: a chosen place the search has filtered out simply has no card.
  const chosenPlace = chosen === null ? null : (places.find((place) => place.row.id === chosen) ?? null);

  // A new search moves the camera to what it found. The camera state follows when the map reports
  // where it came to rest (`onRegionSettled`), as after any flight this component did not start.
  // A query that has found nothing yet is still waiting: a signed-in diver's online rows land a
  // moment after the letters do (final review), and those are what it found.
  const framed = useRef(query);
  useEffect(() => {
    if (framed.current === query) return;
    const found = regionFor(places.map((place) => place.point));
    if (found === null) return;
    framed.current = query;
    map.current?.moveTo(found);
  }, [query, places]);

  // ***Near me* pressed while the map is open goes to the diver** (final review): what is near
  // them is what they asked to see. A fix the map already had when it opened is where it opened.
  const lastNear = useRef(near);
  useEffect(() => {
    if (lastNear.current === near) return;
    lastNear.current = near;
    if (near !== null) map.current?.moveTo(zoomTowards(near));
  }, [near]);

  /** Brings `point` clear of the card when the card would stand over it. */
  const clearOfCard = (point: MapPoint) => {
    const north = camera.latitude + camera.latitudeDelta / 2;
    if ((north - point.latitude) / camera.latitudeDelta > CARD_REACH) {
      moveTo({ ...camera, latitude: point.latitude - camera.latitudeDelta * CLEARANCE });
    }
  };

  const choose = (mark: MapMark) => {
    setChosen(mark.key);
    setPin(null);
    clearOfCard(mark.point);
  };

  const pressWater = (point: MapPoint) => {
    if (!preciseEnough(camera)) {
      moveTo(zoomTowards(point));
      return;
    }
    setPin(point);
    setChosen(null);
    clearOfCard(point);
  };

  return (
    <View style={styles.pickerMap}>
      <DiveMap
        ref={map}
        scheme={scheme}
        region={region}
        onRegionSettled={setCamera}
        marks={marks}
        selected={chosenPlace === null ? null : { kind: kindOf(kind, chosenPlace), key: chosenPlace.row.id }}
        onSelect={choose}
        showsUserLocation={false}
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
          action={t(kind === 'site' ? 'site.useThisSite' : 'picker.useThisCenter')}
          onAction={() => onUse(chosenPlace.row)}
          onClose={() => setChosen(null)}
          bottomInset={bottomInset}
        />
      )}
    </View>
  );
}
