import { useEffect, useRef, useState } from 'react';

import type { SiteMapData } from '../map/siteMapData';
import { afterSeenFor } from '../map/whileSeen';
import { text } from '../text';

const DARK = '(prefers-color-scheme: dark)';

/**
 * **The map a site's page begins with** (#181, board b181). The server sends its ground with the position
 * on it, which is what a visitor without JavaScript keeps; the map comes over it once the page stands,
 * in the same place and size. If it does not come, the ground says so.
 */
export function SiteMap({ data, name, position }: { data: SiteMapData; name: string; position: string | null }) {
  const canvas = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'waiting' | 'drawn' | 'failed'>('waiting');

  useEffect(() => {
    const element = canvas.current;
    if (element === null) return undefined;
    const scheme = window.matchMedia(DARK);
    let drawing = new AbortController();
    const draw = async () => {
      drawing.abort();
      drawing = new AbortController();
      const { signal } = drawing;
      setState('waiting');
      try {
        const [{ drawSiteMap }] = await Promise.all([
          import('../map/drawSiteMap.client'),
          new Promise<void>((seen) => void afterSeenFor(document, 0, seen)),
        ]);
        signal.throwIfAborted();
        const covered = () => parseFloat(getComputedStyle(element.parentElement ?? element).paddingLeft);
        await drawSiteMap(element, data, { title: text.mapOf(name), dark: scheme.matches, covered, signal });
        if (!signal.aborted) setState('drawn');
      } catch {
        if (!signal.aborted) setState('failed');
      }
    };
    void draw();
    scheme.addEventListener('change', draw);
    return () => {
      scheme.removeEventListener('change', draw);
      drawing.abort();
    };
  }, [data, name]);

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
