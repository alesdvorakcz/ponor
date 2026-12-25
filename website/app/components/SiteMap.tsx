import { useEffect, useRef, useState } from 'react';

import type { SiteMapData } from '../map/siteMapData';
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
    let latest = 0;
    let takeAway = () => {};
    const draw = async () => {
      const mine = (latest += 1);
      takeAway();
      takeAway = () => {};
      setState('waiting');
      try {
        const { drawSiteMap } = await import('../map/drawSiteMap.client');
        if (mine !== latest) return;
        const covered = parseFloat(getComputedStyle(element.parentElement ?? element).paddingLeft);
        const remove = await drawSiteMap(element, data, text.mapOf(name), scheme.matches, covered);
        if (mine !== latest) return remove();
        takeAway = remove;
        setState('drawn');
      } catch {
        if (mine === latest) setState('failed');
      }
    };
    void draw();
    scheme.addEventListener('change', draw);
    return () => {
      latest += 1;
      scheme.removeEventListener('change', draw);
      takeAway();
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
