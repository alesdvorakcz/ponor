import { useCallback, useRef, useState } from 'react';

import { cardPlace } from '../map/cardPlace';
import type { DrawnPlaces } from '../map/drawPlacesMap.client';
import type { PlacesMapData } from '../map/placesMapData';
import { useDrawnMap } from '../map/useDrawnMap';
import { text } from '../text';
import { PlaceCard } from './PlaceCard';

/** How far above a card at the map's foot its mark is kept, in pixels. */
const CLEAR = 24;

/**
 * **The map beside a list** (#181): every site of it, and what one is when its mark is pressed. The list
 * says the same without it, so a page without JavaScript, or a map that does not come, loses nothing
 * but the map.
 */
export function PlacesMap({ data: { marks, bounds }, name }: { data: PlacesMapData; name: string }) {
  const canvas = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const chosen = useRef<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);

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
    async (element: HTMLElement, look: { dark: boolean; signal: AbortSignal }) => {
      const { drawPlacesMap } = await import('../map/drawPlacesMap.client');
      look.signal.throwIfAborted();
      const drawn: DrawnPlaces = await drawPlacesMap(element, marks, {
        title: text.mapOfSites(name),
        bounds,
        pageScrolls: true,
        onPress: (at) => {
          chosen.current = at;
          setShown(at);
          drawn.choose(at);
        },
        onMove: () => follow(drawn),
        ...look,
      });
      drawn.choose(chosen.current);
      return drawn;
    },
    [marks, bounds, name, follow],
  );
  const { state, drawn } = useDrawnMap(canvas, draw);

  const place = shown === null ? undefined : marks[shown]?.[3];
  const close = () => {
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
      <noscript>{text.mapNeedsScript}</noscript>
      <div className="map-canvas" ref={canvas} />
      {/* Read out when it comes: the press that brought it was on a picture. */}
      <div className="map-card" aria-live="polite">
        {place !== undefined && (
          <div key={place.path} ref={stand}>
            <PlaceCard place={place} />
          </div>
        )}
      </div>
    </div>
  );
}
