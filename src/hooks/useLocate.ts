import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { movedFrom } from '../domain/pickerMap';
import { ROUGH_POSITION_MAX_AGE_MS, type PositionOutcome, type PositionRefusal } from '../platform/location';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { useForegroundReturn } from './useForegroundReturn';
import { aboutPermission, useLook } from './useLook';
import { type CameraNow } from './useMapCamera';
import { type OpeningRefusal } from './useMapOpening';

export { type CameraNow };

/** Where the phone found the diver; the altitude only from a precise fix that vouches for it (#31). */
export interface LocatedFix {
  latitude: number;
  longitude: number;
  altitude?: number;
}

/**
 * ***Show where I am*, on every map** (#162's placing page, and since #159 the Map tab and the picker's
 * map). One owner, because what it holds is mostly order: which answer is newer, and who moved the map
 * while the phone looked. Each of those was found in a review, once.
 *
 * - **The dot** (`granted`) is drawn while location access is already granted: READ as the screen
 *   opens, on a return to the app, because the switch is in the system's Settings, and when a browser
 *   says the switch in its address bar was changed (#209); and set by a locate that succeeded, unless the
 *   switch was moved while the phone looked, when it is how the switch stands that counts. `granted`
 *   only, since `servicesOff` outranks a grant and `unknown` is a failed read, not a yes. Reading never
 *   asks: a map must not be what spends iOS's one sheet.
 * - **`locate`** is the diver's own press, so `find` may ask. While it looks, `locating` draws the ring
 *   and a second press does nothing. Found, `go` takes the map there. Refused, `refusal` is the reason,
 *   until a later fix, or until a read finds access granted when it was about the permission. Put back to
 *   asking in the address bar, it is not blocked either, and the reason goes too. Refused though access
 *   had just been allowed, it looks once more (`useLook`), and a reason that is left then stands.
 * - **`opened`** is a position the map's own opening found. It stands in for the fix, so a map that
 *   opened on the diver knows it stands on them.
 * - **`openingRefusal`** is why an opening that had to ask was refused (`useMapOpening`, #30). It puts the
 *   dot out as a locate's does, and what is given back is what is left of it: nothing once there is a fix,
 *   or, when it was about the permission, once access is granted or a browser put back to asking. A
 *   sentence saying location is off over the phone's dot would contradict it. A locate's refusal is newer,
 *   and the screen says that one first.
 * - **`here`** is the fix while it still says where the diver is: not once they come back to the app more
 *   than ten minutes after it, the age every rough position in the app is held to. The Map tab is never
 *   closed, and it would go on standing on the harbour an hour after they sailed from it. `fix` is kept.
 *
 * **The answer leaves the map alone when the diver has gone on since the press** (review of PR #203, and
 * #159's): they moved it, are moving it, or opened or placed something on it (`touched`). A locate takes
 * seconds, and one who gave up waiting has chosen what they look at. The fix is kept for the dot either
 * way. What went before the press does not count, a flick still gliding included: *I wandered off, bring
 * me back* is what the button is for. `moved` is the screen's word on how far counts.
 *
 * `find`, `camera` and `go` are used as of the latest render, not as of the press: sites may land while
 * the phone looks, and the Map frames the nearest of those there are.
 */
export function useLocate({
  find,
  camera,
  go,
  opened = null,
  openingRefusal = null,
  moved = movedFrom,
}: {
  find: () => Promise<PositionOutcome>;
  /** Where the map stands now (`useMapCamera`). */
  camera: () => CameraNow;
  go: (fix: LocatedFix) => void;
  opened?: MapPoint | null;
  openingRefusal?: OpeningRefusal | null;
  /** Whether the map counts as moved between two rests; any step by default (`movedFrom`), where the
   * middle of the map is the point being chosen. */
  moved?: (from: MapRegion, to: MapRegion) => boolean;
}): {
  granted: boolean;
  fix: LocatedFix | null;
  here: LocatedFix | null;
  refusal: PositionRefusal | null;
  openingRefusal: PositionRefusal | null;
  locating: boolean;
  locate: () => void;
  /** The diver has opened or placed something on the map. */
  touched: () => void;
  forgetRefusal: () => void;
} {
  const latest = useRef({ find, camera, go, moved });
  useLayoutEffect(() => {
    latest.current = { find, camera, go, moved };
  });
  /** Whether the screen is still there for an answer the phone gives late (a locate takes up to 20 s). */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const [granted, setGranted] = useState(false);
  /** The diver has put the browser back to asking, so a refusal it gave before is no longer true. */
  const [asksAgain, setAsksAgain] = useState(false);
  /** The reason the last locate was refused, until a later one succeeds, or a read of the permission says
   * it is no longer true (`heard`). */
  const [refusal, setRefusal] = useState<PositionRefusal | null>(null);
  /** What the permission says of the dot and of a refusal; `changed` when a browser's switch was moved. */
  const heard = useCallback((state: LocationPermissionState, changed: boolean) => {
    // **A read that failed says nothing** (`unknown`): the dot stays as it was.
    if (state === 'unknown') return;
    setGranted(state === 'granted');
    // Only on word of a change: a browser that grants for one visit may answer *undetermined* all along.
    // It stays so through the reads that find nothing new.
    const reset = changed && state === 'undetermined';
    setAsksAgain((now) => state === 'undetermined' && (now || changed));
    // **A grant outdates a sentence about the permission** (final review): the diver turned
    // location on in Settings and came back, and the dot is drawn, so a locate's *denied* or
    // *servicesOff* would contradict it. A refusal about the fix itself (too long, too rough,
    // failed) is no word on the permission and stands until the next locate.
    if (state === 'granted' || reset) setRefusal((now) => (now !== null && aboutPermission(now) ? null : now));
  }, []);
  /** How many times the phone has answered a look: a read asked before the latest answer is older than it. */
  const answers = useRef(0);
  const readPermission = useCallback((changed = false) => {
    const asked = answers.current;
    void locationPermission().then((state) => {
      // **A read older than a locate's answer is dropped** (review of PR #203): the page opens
      // reading, the diver presses at once and allows access, and the opening's read, asked before
      // the grant, would answer *undetermined* over the found fix and take the dot away.
      if (alive.current && asked === answers.current) heard(state, changed);
    });
  }, [heard]);
  /** A look was refused, a press's or the opening's. The phone has just said so itself, so a dot under
   * *location is off* would contradict it: a browser can take the permission back with the page still
   * open. It is newer than a switch put back to asking before it, too: the question was then raised, and
   * dismissed. `now` is the switch as it stood by then, if it was moved. */
  const refused = ({ reason, now }: OpeningRefusal) => {
    if (aboutPermission(reason)) {
      setGranted(false);
      setAsksAgain(false);
    }
    if (now !== null) heard(now, true);
  };
  // The opening's is taken in as the map opens, in the same render, so its dot is not there for a moment.
  const [openingHeard, setOpeningHeard] = useState<OpeningRefusal | null>(null);
  if (openingRefusal !== openingHeard) {
    setOpeningHeard(openingRefusal);
    if (openingRefusal !== null) refused(openingRefusal);
  }
  useLayoutEffect(() => {
    if (openingRefusal !== null) answers.current += 1;
  }, [openingRefusal]);
  // As the screen opens, and again when its opening finds the diver: an opening that asked has just
  // been granted what the first read said was undetermined.
  const openedOnThem = opened !== null;
  /** When the position the map goes by was found, and whether that is too long ago to be where they are. */
  const foundAt = useRef<number | null>(null);
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    if (openedOnThem) foundAt.current ??= Date.now();
    readPermission();
  }, [readPermission, openedOnThem]);
  useForegroundReturn(() => {
    if (foundAt.current !== null && Date.now() - foundAt.current > ROUGH_POSITION_MAX_AGE_MS) setOutdated(true);
    readPermission();
  });
  const { look } = useLook(() => readPermission(true));

  /** The phone's fix, kept once found, so that moving the map back onto it counts as being there again. */
  const [fix, setFix] = useState<LocatedFix | null>(null);
  const [locating, setLocating] = useState(false);
  /** Whether a locate is out, known at once: the capsule keeps its handler until the ring is drawn,
   * so two taps in one frame would otherwise both ask (review of PR #203). */
  const asking = useRef(false);
  /** How many things the diver has opened or placed on the map. */
  const touches = useRef(0);
  const touched = useCallback(() => {
    touches.current += 1;
  }, []);
  const locate = () => {
    if (asking.current) return;
    asking.current = true;
    setLocating(true);
    // How things stood at the press, to tell whether the diver went on while the phone looked.
    const atPress = latest.current.camera();
    const touchesAtPress = touches.current;
    void look(() => latest.current.find(), () => alive.current).then(({ outcome, now }) => {
      asking.current = false;
      // Left before the phone answered: nothing here is anyone's any more.
      if (!alive.current) return;
      answers.current += 1;
      setLocating(false);
      if (!outcome.found) {
        setRefusal(outcome.reason);
        refused({ reason: outcome.reason, now });
        return;
      }
      const found = { latitude: outcome.latitude, longitude: outcome.longitude, altitude: outcome.altitude };
      setRefusal(null);
      setFix(found);
      foundAt.current = Date.now();
      setOutdated(false);
      // Moved meanwhile, it is the switch that says whether the dot is drawn, unless it could not be read.
      // A browser's dot follows the diver by itself, and over a switch put back to asking it would raise
      // the question.
      if (now === null || now === 'unknown') setGranted(true);
      else heard(now, true);
      if (touches.current !== touchesAtPress) return;
      const stands = latest.current.camera();
      const stood = atPress !== null && atPress !== 'moving';
      if (stood && (stands === 'moving' || (stands !== null && latest.current.moved(atPress, stands)))) return;
      latest.current.go(found);
    });
  };

  const forgetRefusal = useCallback(() => setRefusal(null), []);

  const known = fix ?? opened;
  const outdatedBySwitch = openingRefusal !== null && aboutPermission(openingRefusal.reason) && (granted || asksAgain);
  const openings = openingRefusal === null || known !== null || outdatedBySwitch ? null : openingRefusal.reason;
  return {
    granted,
    fix: known,
    here: outdated ? null : known,
    refusal,
    openingRefusal: openings,
    locating,
    locate,
    touched,
    forgetRefusal,
  };
}
