import { Platform } from 'react-native';
import type MapView from 'react-native-maps';
import type { Camera } from 'react-native-maps';

import { centredOn } from '../domain/mapOpening';
import { type MapRegion } from '../domain/mapSites';

/**
 * How long a flight on iOS is given to say that it has set off, in milliseconds: it does within about 100
 * in a development build on the simulator. And when the map is first read after that, and how long until it
 * is read again. How long a flight takes is MapKit's, whatever it is asked for: the Adriatic to Bali was
 * over in under half a second, Bali to Bonaire in a little more than one.
 */
const SET_OFF_MS = 250;
const READ_MS = 500;
const READ_AGAIN_MS = 250;

/** Two readings of the camera this near, in degrees and as a share of its height, are a map at rest. */
const AT_REST = 1e-6;

function sameCamera(a: Camera, b: Camera): boolean {
  return (
    Math.abs(a.center.latitude - b.center.latitude) < AT_REST &&
    Math.abs(a.center.longitude - b.center.longitude) < AT_REST &&
    Math.abs((a.altitude ?? 0) - (b.altitude ?? 0)) <= (b.altitude ?? 0) * AT_REST
  );
}

/** How much higher a camera is put to have the map say where it is: nothing anybody could see, and its
 * middle stays to the last digit. */
const NUDGE = 1 + 1e-6;

/** Two orders this near are one, in shares of what the map shows: a point or two on a phone. */
const SAME_ORDER = 1 / 500;

/** Whether the map would not be seen to move from one to the other: the phone never finds the diver in
 * quite the same place twice. */
function sameOrder(a: MapRegion, b: MapRegion): boolean {
  return (
    Math.abs(a.latitude - b.latitude) <= b.latitudeDelta * SAME_ORDER &&
    Math.abs(a.longitude - b.longitude) <= b.longitudeDelta * SAME_ORDER &&
    Math.abs(a.latitudeDelta - b.latitudeDelta) <= b.latitudeDelta * SAME_ORDER &&
    Math.abs(a.longitudeDelta - b.longitudeDelta) <= b.longitudeDelta * SAME_ORDER
  );
}

export interface MapFlights {
  /** Whether the map already stands where it is about to be sent, so it is to be put there, not flown. */
  standsAt: (to: MapRegion) => boolean;
  /** The map has just been sent somewhere: by a region, or (null) by a camera. */
  flown: (map: MapView, to: MapRegion | null) => void;
  /** The map says that it has started to move. */
  setOff: () => void;
  /** The map says where it has come to rest. */
  rested: (at: MapRegion) => void;
  /** The map is gone. */
  over: () => void;
}

/**
 * **What iOS does not say about a flight** (#159; review of PR #208).
 *
 * While the library flies the map it holds the map's reports back (`ignoreRegionChanges`,
 * RNMapsMapView.mm), and on iOS 27 that often takes the one from the flight's own end with it: the map says
 * it set off and not that it arrived, so to everybody listening it was still on its way until the diver
 * next moved it. (Not always: the same hold is let go when the tiles have been drawn, and a flight long
 * enough for that is reported.) And sent where it already stands, as by *Show where I am* pressed twice, it never sets
 * off, and the report held back is the diver's own next pan: they left, and the screen had the map
 * standing on them still. Both were seen on the simulator, and so was what ends each. So, on iOS:
 *
 * - **A flight is watched.** Once it has set off, its camera is read until two readings agree, and then the
 *   map is asked where it is: the camera is put where it stands, a millionth higher, which the map answers
 *   with a report like any other. Not after a fixed wait, since asked in the air it would stop there, short
 *   of the diver. A second setting off is the diver taking hold of the map, whose own report comes by itself.
 * - **A map already there is not flown there, but put** (`standsAt`): an order with no time to it holds
 *   nothing back. What counts is the order the map last carried out, until it reports standing anywhere
 *   else. Orders are compared with orders, because the library fits a region to the map's own shape and
 *   the two never match. What the map opened on counts as one.
 * - **A flight that never sets off is given up for being put there**, for a map that stood there without
 *   this having seen it land. Not enough alone: the phone answers when it likes, and a drag begun in that
 *   wait passed for the flight setting off.
 *
 * Android's half of the library holds nothing back, so there nothing is watched.
 */
export function mapFlights(opensOn: MapRegion): MapFlights {
  let ordered: MapRegion | null = opensOn;
  let landed: { order: MapRegion; at: MapRegion } | null = null;
  let moving = false;
  let watch: { map: MapView; setOff: boolean; next: ReturnType<typeof setTimeout> | undefined } | null = null;

  const unwatch = () => {
    if (watch !== null) clearTimeout(watch.next);
    watch = null;
  };
  /** Reads the camera of the map being watched until it is where it was `before`, then asks. A reading that
   * comes back after the watch was given up, or begun again, is nobody's. */
  const read = (watched: NonNullable<typeof watch>, before: Camera | null) => {
    watched.map.getCamera().then(
      (camera) => {
        if (watch !== watched) return;
        if (camera.altitude === undefined) {
          unwatch();
        } else if (before === null || !sameCamera(camera, before)) {
          watched.next = setTimeout(() => read(watched, camera), READ_AGAIN_MS);
        } else {
          unwatch();
          watched.map.setCamera({ ...camera, altitude: camera.altitude * NUDGE });
        }
      },
      // A map that cannot say is left as it is: the diver's next pan reports it.
      () => {
        if (watch === watched) unwatch();
      },
    );
  };

  return {
    standsAt: (to) => Platform.OS === 'ios' && landed !== null && !moving && sameOrder(to, landed.order),
    flown: (map, to) => {
      ordered = to;
      unwatch();
      if (Platform.OS !== 'ios') return;
      const watched: NonNullable<typeof watch> = { map, setOff: false, next: undefined };
      watched.next = setTimeout(() => {
        // It is not going to: whatever sets off from here on is the diver.
        watched.setOff = true;
        if (to !== null) map.animateToRegion(to, 0);
        read(watched, null);
      }, SET_OFF_MS);
      watch = watched;
    },
    setOff: () => {
      moving = true;
      const begun = watch !== null && !watch.setOff ? watch.map : null;
      unwatch();
      if (begun === null) return;
      const watched: NonNullable<typeof watch> = { map: begun, setOff: true, next: undefined };
      watched.next = setTimeout(() => read(watched, null), READ_MS);
      watch = watched;
    },
    rested: (at) => {
      moving = false;
      unwatch();
      if (ordered !== null) landed = centredOn(at, ordered) ? { order: ordered, at } : null;
      else if (landed !== null && !sameOrder(at, landed.at)) landed = null;
      ordered = null;
    },
    over: unwatch,
  };
}
