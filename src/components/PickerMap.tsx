import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { regionFor, type MapRegion } from '../domain/mapSites';
import { type PickerMapPlace, type PickerRow, type PlaceKind } from '../domain/placePicker';
import {
  formatCenterMarkLabel,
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
 * **The map follows the search**: a new query moves the camera to frame what it found, and a mark
 * the search has taken off the map takes its card with it — a card for a place the map no longer
 * shows would offer to pick something the diver cannot see.
 */
export function PickerMap({
  kind,
  scheme,
  places,
  region,
  query,
  wording,
  onUse,
  bottomInset,
}: {
  kind: PlaceKind;
  scheme: ColorScheme;
  places: readonly PickerMapPlace[];
  /** Where the map opens — read once, as `DiveMap`'s `region` is. */
  region: MapRegion;
  /** The search, so the camera can move when it changes. */
  query: string;
  wording: PickerWording;
  onUse: (row: PickerRow) => void;
  bottomInset: number;
}) {
  const styles = makeStyles(scheme);
  const map = useRef<DiveMapHandle | null>(null);
  const [camera, setCamera] = useState<MapRegion>(region);
  const [chosen, setChosen] = useState<string | null>(null);
  const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
  const marks = useMemo(() => places.map((place) => markOf(kind, place, unnamed)), [kind, places, unnamed]);
  // Derived, not stored: a chosen place the search has filtered out simply has no card.
  const chosenPlace = chosen === null ? null : (places.find((place) => place.row.id === chosen) ?? null);

  const lastQuery = useRef(query);
  useEffect(() => {
    if (lastQuery.current === query) return;
    lastQuery.current = query;
    const found = regionFor(places.map((place) => place.point));
    if (found !== null) map.current?.moveTo(found);
  }, [query, places]);

  const choose = (mark: MapMark) => {
    setChosen(mark.key);
    const north = camera.latitude + camera.latitudeDelta / 2;
    if ((north - mark.point.latitude) / camera.latitudeDelta > CARD_REACH) {
      map.current?.moveTo({ ...camera, latitude: mark.point.latitude - camera.latitudeDelta * CLEARANCE });
    }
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
      />
      {chosenPlace === null ? (
        <View style={styles.pickerMapHint} pointerEvents="none">
          <Text style={styles.pickerMapHintText}>{t('picker.mapHint')}</Text>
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
