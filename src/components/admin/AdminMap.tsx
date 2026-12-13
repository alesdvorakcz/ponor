import { useMemo } from 'react';
import { View, useColorScheme } from 'react-native';

import type { NearbyPlace } from '../../cloud/admin';
import { regionFor, type MapPoint } from '../../domain/mapSites';
import type { PlaceKind } from '../../domain/placePicker';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { DiveMap } from '../DiveMap';
import type { MapMark } from '../mapMarks';

/** A place the server calls public; every other neighbour it lists is in review. */
const PUBLIC = 'active';

/**
 * **The admin map's marks** for a place's neighbours: public ones as the community's dot (a site) or
 * square (a centre), ones still in review the same shape **hollow and dashed** (`inReview`), and one
 * that has no position or no name left out — a mark with nothing to draw it at or to call it by. The
 * place itself is the map's `pin`, not a mark.
 */
export function neighbourMarks(kind: PlaceKind, nearby: readonly NearbyPlace[]): MapMark[] {
  return nearby.flatMap((place): MapMark[] => {
    if (place.position === null) return [];
    const name = place.name ?? '';
    const inReview = place.status !== PUBLIC;
    const base = { key: place.id, label: name, name, point: place.position };
    return [
      kind === 'site'
        ? { ...base, kind: 'community', ...(inReview ? { inReview: true } : {}) }
        : { ...base, kind: 'centers', ...(inReview ? { inReview: true } : {}) },
    ];
  });
}

/**
 * **The map card of a place's pane** (#56): the browser's `DiveMap` with this place as the pin and
 * its neighbours around it, fitted to all of them. Nothing is drawn for a place with no position
 * and no neighbour with one — there is nowhere to look.
 */
export function AdminMap({
  kind,
  pin,
  nearby,
}: {
  kind: PlaceKind;
  pin: MapPoint | null;
  nearby: readonly NearbyPlace[];
}) {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const marks = useMemo(() => neighbourMarks(kind, nearby), [kind, nearby]);
  const region = useMemo(() => regionFor([...(pin === null ? [] : [pin]), ...marks.map((mark) => mark.point)]), [pin, marks]);
  if (region === null) return null;
  return (
    <View style={styles.adminMap}>
      <DiveMap
        scheme={scheme}
        region={region}
        onRegionSettled={() => {}}
        marks={marks}
        selected={null}
        onSelect={() => {}}
        showsUserLocation={false}
        pin={pin}
      />
    </View>
  );
}
