import { type RefObject, useEffect, useRef, useState } from 'react';

import { afterSeenFor } from './whileSeen';

const DARK = '(prefers-color-scheme: dark)';

/**
 * Draws a map over the ground the server sent, once the page stands and is looked at, and again when the
 * browser turns dark or light. `draw` is what brings MapLibre in, and must be the same one until there is
 * another map to draw. If the map does not come, the ground says so.
 */
export function useDrawnMap<T>(
  canvas: RefObject<HTMLElement | null>,
  draw: (element: HTMLElement, look: { dark: boolean; signal: AbortSignal }) => Promise<T>,
): { state: 'waiting' | 'drawn' | 'failed'; drawn: RefObject<T | null> } {
  const [state, setState] = useState<'waiting' | 'drawn' | 'failed'>('waiting');
  const drawn = useRef<T | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (element === null) return undefined;
    const scheme = window.matchMedia(DARK);
    let drawing = new AbortController();
    const redraw = async () => {
      drawing.abort();
      drawing = new AbortController();
      const { signal } = drawing;
      drawn.current = null;
      setState('waiting');
      try {
        await new Promise<void>((seen) => void afterSeenFor(document, 0, seen));
        signal.throwIfAborted();
        const made = await draw(element, { dark: scheme.matches, signal });
        if (signal.aborted) return;
        drawn.current = made;
        setState('drawn');
      } catch {
        if (!signal.aborted) setState('failed');
      }
    };
    void redraw();
    scheme.addEventListener('change', redraw);
    return () => {
      scheme.removeEventListener('change', redraw);
      drawing.abort();
      drawn.current = null;
    };
  }, [canvas, draw]);

  return { state, drawn };
}
