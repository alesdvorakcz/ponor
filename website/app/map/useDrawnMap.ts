import { type RefObject, useEffect, useRef, useState } from 'react';

import { loadAnew } from '../loadAnew';
import { MissingScript, untilItComes } from '../untilItComes';
import { afterSeenFor } from './whileSeen';

const DARK = '(prefers-color-scheme: dark)';

/**
 * Draws a map over the ground the server sent, once the page stands and is looked at, and again when the
 * browser turns dark or light. `draw` is what brings MapLibre in, and must be the same one until there is
 * another map to draw. `keep` takes from a map that is about to be drawn anew what the next one is to
 * begin with. If the map does not come, the ground says so, and **one that comes after that still takes its
 * place** (`untilItComes.ts`).
 */
export function useDrawnMap<T, K = null>(
  canvas: RefObject<HTMLElement | null>,
  draw: (element: HTMLElement, look: { dark: boolean; signal: AbortSignal; kept: K | null }) => Promise<T>,
  keep?: (drawn: T) => K,
): { state: 'waiting' | 'drawn' | 'failed'; drawn: RefObject<T | null> } {
  const [state, setState] = useState<'waiting' | 'drawn' | 'failed'>('waiting');
  const drawn = useRef<T | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (element === null) return undefined;
    const scheme = window.matchMedia(DARK);
    let drawing = new AbortController();
    let kept: K | null = null;
    const redraw = async () => {
      // Before it is taken away. One that had not come yet leaves what the one before it left.
      if (drawn.current !== null && keep !== undefined) kept = keep(drawn.current);
      drawing.abort();
      drawing = new AbortController();
      const { signal } = drawing;
      drawn.current = null;
      setState('waiting');
      const failed = () => setState('failed');
      try {
        await new Promise<void>((seen) => void afterSeenFor(document, 0, seen));
        signal.throwIfAborted();
        const made = await untilItComes((one) => draw(element, { dark: scheme.matches, signal: one, kept }), { signal, failed });
        if (signal.aborted) return;
        drawn.current = made;
        setState('drawn');
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof MissingScript) await loadAnew({ signal, failed });
        else failed();
      }
    };
    void redraw();
    scheme.addEventListener('change', redraw);
    return () => {
      scheme.removeEventListener('change', redraw);
      drawing.abort();
      drawn.current = null;
    };
  }, [canvas, draw, keep]);

  return { state, drawn };
}
