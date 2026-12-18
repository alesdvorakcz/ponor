import { Platform } from 'react-native';
import type MapView from 'react-native-maps';

import { centredOn } from '../domain/mapOpening';
import { type MapRegion } from '../domain/mapSites';

/**
 * How long a flight on iOS is given to say that it has set off, and then to be over, in milliseconds. It
 * sets off within about 100 in a development build on the simulator. How long it takes is MapKit's,
 * whatever it is asked for, and one from the Adriatic to the Red Sea is over well within the second.
 */
const SET_OFF_MS = 250;
const LANDED_MS = 1000;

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
 * RNMapsMapView.mm), and on iOS 27 that takes the one from the flight's own end with it: the map says it
 * set off and never that it arrived, so to everybody listening it was still on its way until the diver
 * next moved it. And sent where it already stands, as by *Show where I am* pressed twice, it never sets
 * off, and the report held back is the diver's own next pan: they left, and the screen had the map
 * standing on them still. Both were seen on the simulator, and so was what ends each. So, on iOS:
 *
 * - **A flight is watched.** Once it has set off and had the time to land, the map is asked where it is:
 *   its camera is put where it stands, a millionth higher, which it answers with a report like any other.
 *   A second setting off is the diver taking hold of the map, whose own report comes by itself.
 * - **A map already there is not flown there, but put** (`standsAt`): an order with no time to it holds
 *   nothing back. What counts is the order the map last carried out, until it reports standing anywhere
 *   else. Orders are compared with orders, because the library fits a region to the map's own shape and
 *   the two never match. What the map opened on counts as one.
 * - **A flight that never sets off is given up for being put there**, for a map that stood there without
 *   this having seen it land. Not enough alone: the phone answers when it likes, and a drag begun in that
 *   wait passed for the flight setting off.
 *
 * Android reports its flights, so there nothing is watched.
 */
export function mapFlights(opensOn: MapRegion): MapFlights {
  let ordered: MapRegion | null = opensOn;
  let landed: { order: MapRegion; at: MapRegion } | null = null;
  let moving = false;
  let over = false;
  let watch: { map: MapView; setOff: boolean; next: ReturnType<typeof setTimeout> } | null = null;

  const unwatch = () => {
    if (watch !== null) clearTimeout(watch.next);
    watch = null;
  };
  const askWhere = (map: MapView) => {
    watch = null;
    map.getCamera().then(
      (camera) => {
        // Gone, or sent off again, since it was asked.
        if (over || watch !== null || camera.altitude === undefined) return;
        map.setCamera({ ...camera, altitude: camera.altitude * NUDGE });
      },
      // A map that cannot say is left as it is: the diver's next pan reports it.
      () => {},
    );
  };

  return {
    standsAt: (to) => Platform.OS === 'ios' && landed !== null && !moving && sameOrder(to, landed.order),
    flown: (map, to) => {
      ordered = to;
      over = false;
      unwatch();
      if (Platform.OS !== 'ios') return;
      const giveUp = () => {
        if (to !== null) map.animateToRegion(to, 0);
        askWhere(map);
      };
      watch = { map, setOff: false, next: setTimeout(giveUp, SET_OFF_MS) };
    },
    setOff: () => {
      moving = true;
      const begun = watch !== null && !watch.setOff ? watch.map : null;
      unwatch();
      if (begun !== null) watch = { map: begun, setOff: true, next: setTimeout(() => askWhere(begun), LANDED_MS) };
    },
    rested: (at) => {
      moving = false;
      unwatch();
      if (ordered !== null) landed = centredOn(at, ordered) ? { order: ordered, at } : null;
      else if (landed !== null && !sameOrder(at, landed.at)) landed = null;
      ordered = null;
    },
    over: () => {
      over = true;
      unwatch();
    },
  };
}
