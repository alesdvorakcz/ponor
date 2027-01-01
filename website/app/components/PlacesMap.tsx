import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useDiver } from '../diver/useDiver';
import { cameraIn } from '../map/cameraIn';
import { cardPlace } from '../map/cardPlace';
import type { Camera, DrawnPlaces } from '../map/drawPlacesMap.client';
import type { ListMark, PlacesMapData } from '../map/placesMapData';
import { useDrawnMap } from '../map/useDrawnMap';
import { text } from '../text';
import { script } from '../untilItComes';
import { PlaceCard } from './PlaceCard';

/** How far above a card at the map's foot its mark is kept, in pixels. */
const CLEAR = 24;

const NONE: readonly ListMark[] = [];
const whereItWas = (drawn: DrawnPlaces): Camera => drawn.camera();

interface PlacesMapProps {
  /** The marks of one list. A map with other marks is another map, and is told so by its `key`. */
  data: PlacesMapData;
  /** What the map is called to a screen reader. */
  title: string;
  /** Said in the map's place to somebody without JavaScript. */
  needsScript: string;
  /** A page that is there for its map: a wheel and one finger move it, and its address says where it is. */
  whole?: boolean;
  /** Marks beside those of `data`, which can come and go: the dive centres of the map page. */
  more?: readonly ListMark[];
  /** What one of `more` is, for its card. */
  moreKind?: string | null;
  /** Which marks to leave on it; all of them without this. */
  wanted?: ((mark: ListMark) => boolean) | null;
  /** The marks in view, each time the map comes to rest or is given others, and the `more` that was on it then. */
  onView?: (inView: ListMark[], more: readonly ListMark[]) => void;
}

/**
 * **A map of many sites** (#181), and what one of them is when its mark is pressed. A list beside it says
 * the same without it, so a page without JavaScript, or a map that does not come, loses nothing but the
 * map.
 */
export function PlacesMap({ data, title, needsScript, whole = false, more = NONE, moreKind = null, wanted = null, onView }: PlacesMapProps) {
  // The next hundred of a list comes with the same marks, and the map is not to be drawn anew for them.
  const [{ marks, bounds }] = useState(data);
  const all = useMemo(() => [...marks, ...more], [marks, more]);
  const { diver } = useDiver();
  const dived = useMemo(() => diver && all.map(([, , , line]) => diver.at(line)), [diver, all]);
  const canvas = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const chosen = useRef<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  // Kept from the first try to the next: MapLibre takes it out of the address with a map that did not come.
  const said = useRef<Camera | null>(null);
  // What the drawn map was last given; nothing while it is drawn anew.
  const standing = useRef<{ all: readonly ListMark[]; more: readonly ListMark[] } | null>(null);
  const report = useCallback(
    (drawn: DrawnPlaces) => {
      if (standing.current === null) return;
      const { all, more } = standing.current;
      onView?.(drawn.inView().flatMap((at) => (all[at] === undefined ? [] : [all[at]])), more);
    },
    [onView],
  );

  // The card goes with its mark while the map is moved, without React drawing the page for each step.
  const follow = useCallback((drawn: DrawnPlaces | null) => {
    const [element, map, at] = [card.current, canvas.current, chosen.current];
    const spot = at === null || drawn === null ? null : drawn.spot(at);
    if (element === null || map === null || spot === null) return;
    const { left, top } = cardPlace(spot, { width: element.offsetWidth, height: element.offsetHeight }, { width: map.clientWidth, height: map.clientHeight });
    element.style.setProperty('--card-left', `${left}px`);
    element.style.setProperty('--card-top', `${top}px`);
  }, []);

  const draw = useCallback(
    async (element: HTMLElement, { dark, signal, kept }: { dark: boolean; signal: AbortSignal; kept: Camera | null }) => {
      standing.current = null;
      if (whole) said.current ??= cameraIn(window.location.hash);
      const { drawPlacesMap } = await script(() => import('../map/drawPlacesMap.client'));
      signal.throwIfAborted();
      const drawn: DrawnPlaces = await drawPlacesMap(element, marks, {
        title,
        bounds,
        pageScrolls: !whole,
        hash: whole,
        onPress: (at) => {
          chosen.current = at;
          setShown(at);
          drawn.choose(at);
        },
        onMove: () => follow(drawn),
        onRest: () => report(drawn),
        dark,
        signal,
        camera: kept ?? said.current,
      });
      drawn.choose(chosen.current);
      follow(drawn);
      return drawn;
    },
    [marks, bounds, title, whole, report, follow],
  );
  const { state, drawn } = useDrawnMap(canvas, draw, whereItWas);

  // Asked for again once the map is drawn: it is drawn with all of `data`. While there is no map nothing is in view, so what
  // comes to a map that failed is neither counted nor listed until it is there.
  useEffect(() => {
    if (state !== 'drawn' || drawn.current === null) return;
    drawn.current.show(all, wanted ?? (() => true), dived);
    standing.current = { all, more };
    report(drawn.current);
    // A mark that has gone does not come back pressed.
    if (chosen.current === null || all[chosen.current] !== undefined) return;
    chosen.current = null;
    setShown(null);
    drawn.current.choose(null);
  }, [drawn, state, wanted, all, more, dived, report]);

  const pressed = shown === null ? undefined : all[shown];
  // A mark that is no longer on the map takes its card with it.
  const place = pressed === undefined || (wanted !== null && !wanted(pressed)) ? undefined : pressed[3];
  const close = () => {
    // The link that had the focus goes with the card.
    if (card.current?.contains(document.activeElement)) drawn.current?.focus();
    chosen.current = null;
    setShown(null);
    drawn.current?.choose(null);
  };
  const stand = useCallback(
    (element: HTMLDivElement | null) => {
      card.current = element;
      follow(drawn.current);
      const [map, at] = [canvas.current, chosen.current];
      const spot = at === null ? null : (drawn.current?.spot(at) ?? null);
      if (element === null || map === null || spot === null) return;
      // On a phone the card stands at the map's foot, and the mark may be under it.
      const [over, top] = [element.getBoundingClientRect(), map.getBoundingClientRect().top];
      if (over.left - map.getBoundingClientRect().left < spot.x && spot.x < over.right && spot.y > over.top - top - CLEAR) drawn.current?.lift(spot.y - (over.top - top) + CLEAR);
    },
    [drawn, follow],
  );

  return (
    <div className={state === 'drawn' ? 'map map-of-places map-drawn' : 'map map-of-places'} onKeyDown={(event) => event.key === 'Escape' && close()}>
      <p>{state === 'failed' && text.noMap}</p>
      <noscript>{needsScript}</noscript>
      <div className="map-canvas" ref={canvas} />
      {/* Read out when it comes: the press that brought it was on a picture. */}
      <div className="map-card" aria-live="polite">
        {place !== undefined && (
          <div key={place.path} ref={stand}>
            <PlaceCard place={place} kind={shown !== null && shown >= marks.length ? moreKind : null} times={shown === null ? 0 : dived?.[shown]} />
          </div>
        )}
      </div>
    </div>
  );
}
