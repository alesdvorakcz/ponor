import { useCallback, useEffect, useRef, useState } from 'react';

import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { refusedRegion, zoomTowards } from '../domain/pickerMap';
import { roughPosition, type PositionRefusal } from '../platform/location';
import { type LocationPermissionState } from '../platform/locationPermission';
import { useLook } from './useLook';

/** Why an opening's own ask was refused, and how a browser's switch stood by then if it was moved
 * meanwhile (`useLook`). */
export interface OpeningRefusal {
  reason: PositionRefusal;
  now: LocationPermissionState | null;
}

/** A map that is off, waiting on the phone's answer, or open — and, open, whether it was
 * refused, and the diver's position when it opened on them (#159): the map then stands on them from the
 * start, as after a press on *Show where I am*. */
export type MapOpening =
  | { state: 'closed' }
  | { state: 'asking' }
  | { state: 'open'; region: MapRegion; refusal: OpeningRefusal | null; around: MapPoint | null };

/**
 * **Opening a map that may have to ask where the diver is** (issue #30) — the picker's map and
 * the placing screen's, one path so they can never ask two ways.
 *
 * `open(rule, every)` takes `pickerMapOpening`'s answer (domain/pickerMap.ts). A region opens at
 * once. `'ask'` — nothing to frame — asks `roughPosition`, as the picker's row that asks does (the owner's call,
 * 2026-11-29): a fix opens on that point, a single place's view; a refusal opens on `every()`
 * place the phone holds, zoomed out (`refusedRegion`), and carries the reason for the screen to
 * say (`useLocate` holds it until something outdates it). The fix centres the map and is stored nowhere. A caller whose own region is already the diver's
 * position says so (`around`).
 *
 * **An answer that lands after the diver moved on changes nothing** (#30's review focus): `close`
 * and unmounting both drop the ask in flight, and an open map is never replaced by a late one.
 */
export function useMapOpening(initial?: { rule: MapRegion | 'ask'; every: () => readonly MapPoint[] }): {
  opening: MapOpening;
  open: (rule: MapRegion | 'ask', every: () => readonly MapPoint[], around?: MapPoint | null) => void;
  close: () => void;
} {
  // A screen that opens straight onto a map (the placing screen) hands its rule in: a region opens
  // at once, and `'ask'` starts asking on mount.
  const [opening, setOpening] = useState<MapOpening>(() =>
    initial === undefined
      ? { state: 'closed' }
      : initial.rule === 'ask'
        ? { state: 'asking' }
        : { state: 'open', region: initial.rule, refusal: null, around: null },
  );
  const alive = useRef(true);
  // Which ask is the live one; null when none is. Each ask gets the next number.
  const pending = useRef<number | null>(null);
  const asks = useRef(0);

  // The answer half of an ask: it sets state only after the phone has answered, and only for the
  // ask still live on a mounted screen.
  const { look } = useLook();
  const answer = useCallback(async (ask: number, every: () => readonly MapPoint[]) => {
    const wanted = () => alive.current && pending.current === ask;
    const { outcome, now } = await look(roughPosition, wanted);
    if (!wanted()) return;
    pending.current = null;
    if (!outcome.found) {
      setOpening({ state: 'open', region: refusedRegion(every()), refusal: { reason: outcome.reason, now }, around: null });
      return;
    }
    const around = { latitude: outcome.latitude, longitude: outcome.longitude };
    setOpening({ state: 'open', region: zoomTowards(around), refusal: null, around });
  }, [look]);

  const startingRule = useRef(initial);
  useEffect(() => {
    alive.current = true;
    const start = startingRule.current;
    if (start?.rule === 'ask' && pending.current === null) {
      const ask = ++asks.current;
      pending.current = ask;
      void answer(ask, start.every);
    }
    return () => {
      alive.current = false;
      pending.current = null;
    };
  }, [answer]);

  const open = useCallback(
    (rule: MapRegion | 'ask', every: () => readonly MapPoint[], around: MapPoint | null = null) => {
      if (rule !== 'ask') {
        pending.current = null;
        setOpening({ state: 'open', region: rule, refusal: null, around });
        return;
      }
      if (pending.current !== null) return;
      const ask = ++asks.current;
      pending.current = ask;
      setOpening({ state: 'asking' });
      void answer(ask, every);
    },
    [answer],
  );

  const close = useCallback(() => {
    pending.current = null;
    setOpening({ state: 'closed' });
  }, []);

  return { opening, open, close };
}
