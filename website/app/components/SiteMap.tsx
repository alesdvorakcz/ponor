import { useCallback, useEffect, useRef } from 'react';

import { useDiver } from '../diver/useDiver';
import type { SiteMapData } from '../map/siteMapData';
import { useDrawnMap } from '../map/useDrawnMap';
import { text } from '../text';
import { script } from '../untilItComes';

/**
 * **The map a site's page begins with** (#181, board b181). The server sends its ground with the position
 * on it, which is what a visitor without JavaScript keeps; the map comes over it once the page stands,
 * in the same place and size. If it does not come, the ground says so.
 */
export function SiteMap({ data, name, position }: { data: SiteMapData; name: string; position: string | null }) {
  const canvas = useRef<HTMLDivElement>(null);
  const draw = useCallback(
    async (element: HTMLElement, { dark, signal }: { dark: boolean; signal: AbortSignal }) => {
      const { drawSiteMap } = await script(() => import('../map/drawSiteMap.client'));
      signal.throwIfAborted();
      const covered = () => parseFloat(getComputedStyle(element.parentElement ?? element).paddingLeft);
      return drawSiteMap(element, data, { title: text.mapOf(name), covered, dark, signal });
    },
    [data, name],
  );
  const { state, drawn } = useDrawnMap(canvas, draw);
  const { diver } = useDiver();
  // They come after the map or before it, and go when somebody signs out.
  const told = useRef(false);
  useEffect(() => {
    if (state !== 'drawn') told.current = false;
    else if (diver !== null || told.current) {
      drawn.current?.showDived((place) => diver?.at(place) ?? 0);
      told.current = diver !== null;
    }
  }, [state, drawn, diver]);

  return (
    <div className={state === 'drawn' ? 'map map-drawn' : 'map'}>
      <p>
        {state === 'failed' && (
          <>
            {text.noMap}
            <br />
          </>
        )}
        <span className="map-position">{position}</span>
      </p>
      <div className="map-canvas" ref={canvas} />
    </div>
  );
}
