import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { aroundRegion, openingView } from '../domain/mapOpening';
import { refitRegion, regionFor, type MapPoint, type MapRegion } from '../domain/mapSites';
import { grantedPosition } from '../platform/location';

/** Where the Map opens, and the diver's position when it opened around them: the Map then stands on them
 * from the start, as after a press on *Show where I am* (#159). */
export interface OpeningView {
  region: MapRegion | null;
  around: MapPoint | null;
}

const UNDECIDED: OpeningView = { region: null, around: null };

/**
 * **Where the Map tab opens, decided once** (issue #158): the diver's own places when they have any,
 * else around them when Ponor may already know where they are, else the opening view. Null until it is
 * decided, and the screen draws no map until then, because a `MapView` reads its region once (M3l): a
 * map opened early on the wrong place could only be put right by a jump under the diver's finger.
 *
 * **Once means once.** Places that land later, dives a sign-in brings, a window turned on its side:
 * none of them moves a map the diver is already reading. `ready` is the caller's word that the logbook
 * and the sites have been read, so that *no dives* is an answer and not a question.
 */
export function useOpeningView({
  ready,
  own,
  sites,
}: {
  ready: boolean;
  own: readonly MapPoint[];
  sites: readonly MapPoint[];
}): OpeningView {
  const window = useWindowDimensions();
  const [view, setView] = useState<OpeningView>(UNDECIDED);
  // Set during render, React's own pattern for state derived from what a render saw: the map is there
  // in the first frame the dives are.
  if (view.region === null && ready && own.length > 0) setView({ region: regionFor(own), around: null });

  // What the answer is measured by when it comes, up to two seconds after it was asked for: a first
  // download may have landed sites in between.
  const latest = useRef({ sites, window });
  useLayoutEffect(() => {
    latest.current = { sites, window };
  });

  const looking = view.region === null && ready && own.length === 0;
  useEffect(() => {
    if (!looking) return undefined;
    let wanted = true;
    void grantedPosition().then((at) => {
      if (!wanted) return;
      setView({ region: at === null ? openingView(latest.current.window) : aroundRegion(at, latest.current.sites), around: at });
    });
    return () => {
      wanted = false;
    };
  }, [looking]);

  return view;
}

/**
 * **That view opened out as far as the nearest marks, when not one of them is in it** (review of PR #187):
 * centres alone, over a bay without one. The map leaves the screen with the last kind switched off, so
 * the press that brings it back has no map to move (M3l), and this is what reaches what was pressed.
 * `settled` is false while the marks are still landing.
 */
export function useReachingView(view: MapRegion | null, marks: readonly { point: MapPoint }[], settled: boolean): MapRegion | null {
  return useMemo(() => (settled ? (refitRegion(view, marks.map((mark) => mark.point)) ?? view) : view), [view, marks, settled]);
}
