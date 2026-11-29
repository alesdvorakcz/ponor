import { useCallback, useEffect, useRef, useState } from 'react';

import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { refusedRegion, zoomTowards } from '../domain/pickerMap';
import { roughPosition, type PositionOutcome, type PositionRefusal } from '../platform/location';

/** A map that is off, waiting on the phone's answer, or open — and, open, whether it was refused. */
export type MapOpening =
  | { state: 'closed' }
  | { state: 'asking' }
  | { state: 'open'; region: MapRegion; refusal: PositionRefusal | null };

/**
 * **Opening a map that may have to ask where the diver is** (issue #30) — the picker's map and
 * the placing screen's, one path so they can never ask two ways.
 *
 * `open(rule, every)` takes `pickerMapOpening`'s answer (domain/pickerMap.ts). A region opens at
 * once. `'ask'` — nothing to frame — asks `roughPosition`, as *Near me* does (the owner's call,
 * 2026-11-29): a fix opens on that point, a single place's view; a refusal opens on `every()`
 * place the phone holds, zoomed out (`refusedRegion`), and carries the reason for the screen to
 * say. The fix centres the map and is kept nowhere.
 *
 * **An answer that lands after the diver moved on changes nothing** (#30's review focus): `close`
 * and unmounting both drop the ask in flight, and an open map is never replaced by a late one.
 */
export function useMapOpening(): {
  opening: MapOpening;
  open: (rule: MapRegion | 'ask', every: () => readonly MapPoint[]) => void;
  close: () => void;
} {
  const [opening, setOpening] = useState<MapOpening>({ state: 'closed' });
  const alive = useRef(true);
  // Which ask is the live one; null when none is. Each ask gets the next number.
  const pending = useRef<number | null>(null);
  const asks = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const open = useCallback((rule: MapRegion | 'ask', every: () => readonly MapPoint[]) => {
    if (rule !== 'ask') {
      pending.current = null;
      setOpening({ state: 'open', region: rule, refusal: null });
      return;
    }
    if (pending.current !== null) return;
    const ask = ++asks.current;
    pending.current = ask;
    setOpening({ state: 'asking' });
    void (async () => {
      let outcome: PositionOutcome;
      try {
        outcome = await roughPosition();
      } catch {
        outcome = { found: false, reason: 'failed' };
      }
      if (!alive.current || pending.current !== ask) return;
      pending.current = null;
      setOpening(
        outcome.found
          ? { state: 'open', region: zoomTowards({ latitude: outcome.latitude, longitude: outcome.longitude }), refusal: null }
          : { state: 'open', region: refusedRegion(every()), refusal: outcome.reason },
      );
    })();
  }, []);

  const close = useCallback(() => {
    pending.current = null;
    setOpening({ state: 'closed' });
  }, []);

  return { opening, open, close };
}
