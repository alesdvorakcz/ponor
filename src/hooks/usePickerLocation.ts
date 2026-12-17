import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type MapPoint } from '../domain/mapSites';
import { grantedPosition, roughPosition, type PositionOutcome } from '../platform/location';
import { locationPermission } from '../platform/locationPermission';
import { useForegroundReturn } from './useForegroundReturn';

/** Why the row that asks is a refusal now: the three sentences it can say. */
export type NearRefusal = 'denied' | 'servicesOff' | 'failed';

export type PickerLocation =
  | { state: 'reading' } // the permission read is out
  | { state: 'locating' } // granted, the fix is coming (the Looking line)
  | { state: 'on'; fix: MapPoint }
  | { state: 'ask' } // undetermined or unknown: the row that asks, in the slot
  | { state: 'asking'; at: 'slot' | 'end' } // pressed, the phone answers (the ring, where the row stood)
  | { state: 'refused'; reason: NearRefusal; at: 'slot' | 'end' };

/**
 * **Where the diver is for the picker: read when Ponor may already know, asked only on a press**
 * (#161, DESIGN.md §0.6).
 *
 * The rule this hook exists to carry is that **the page never asks for the location by itself.** iOS
 * spends its one permission sheet the first time anything asks, so a sheet raised by a page merely being
 * opened is a sheet the diver never chose and cannot get back. Opening reads the standing answer
 * (`locationPermission`, which cannot raise a sheet); the only call here that can raise one is
 * `roughPosition`, and only `ask` makes it, which only the row's press reaches. The Map tab's opening
 * (#158) follows the same rule, and so does this.
 *
 * What the page does with each answer is the table of the picker spec's section 2:
 *
 * | Standing answer or outcome        | State                         | A press                      |
 * |-----------------------------------|-------------------------------|------------------------------|
 * | `granted`                         | `locating`, then `on`         |                              |
 * | `granted`, no fix in time         | `refused` failed, in the slot | asks again                   |
 * | `undetermined`, `unknown`         | `ask`                         | `ask`: the system sheet      |
 * | a press, while the phone answers  | `asking`, where the row stood | nothing                      |
 * | `denied`, `servicesOff` at open   | `refused`, at the end         | opens the phone's Settings   |
 * | a press found a position          | `on`                          |                              |
 * | a press was refused               | `refused`, at the end         | Settings, or asks again      |
 *
 * **A refusal known at open stands at the end from the first frame, and a refusal that answers a press
 * moves there**, so a row only ever moves as the answer to the diver's own act. **While the phone
 * answers, the row stays where it was pressed** (`asking`'s `at`): its ring turns on the control the
 * diver touched (#153), and a row pressed at the end does not jump up to the slot and back. A refusal
 * that is not about a switch (`timedOut`, `imprecise`, `failed`) is one `failed`: all three say *try
 * again*.
 *
 * **Coming back from Settings re-reads the permission** (`useForegroundReturn`), because the diver
 * leaves to flip a switch and returns to a row that is wrong unless something looks again. If it is now
 * granted the page takes a fix and the row becomes *Near you*; if not, nothing changes. A fix already on
 * is left alone. **So does coming back to the page** (`recheck`, which the page calls when it is focused
 * again): the map page it pushed may have asked and been allowed, and in a browser that answer changes
 * no app state, so only the page's own return can notice it (review of PR #204).
 *
 * **`openSettings` is never a dead control.** Where the platform has no settings page to open (a
 * browser: `Linking.openSettings` rejects there) it asks instead, which is a press and so allowed to.
 *
 * **A press while the phone is answering asks nothing.** The ref rather than the state decides it,
 * because two taps can land before the re-render that would show the first. And an answer that lands
 * after the page has gone is dropped, as the old *Near me* dropped it.
 *
 * `active` is false for the centre picker whose site has a position: your own position adds nothing
 * there, so nothing is read and the state stays `reading`. It is false too while that page's site has
 * not answered, since the page may turn out to be that one. Nothing about the position is stored.
 */
export function usePickerLocation(active: boolean): {
  location: PickerLocation;
  ask: () => void;
  openSettings: () => void;
  /** Read the permission again, as a return to the foreground does: for the page's own return. */
  recheck: () => void;
} {
  const [location, setLocation] = useState<PickerLocation>({ state: 'reading' });
  // What the callbacks decide from: the state they would otherwise close over is a render behind.
  const current = useRef<PickerLocation>(location);
  const set = useCallback((next: PickerLocation) => {
    current.current = next;
    setLocation(next);
  }, []);
  /** A fix or an answer is out. A second press, or a return, waits for it. */
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** Granted: take the fix. Nothing here can raise a sheet. */
  const locate = useCallback(async () => {
    busy.current = true;
    set({ state: 'locating' });
    let fix: MapPoint | null;
    try {
      fix = await grantedPosition();
    } catch {
      fix = null;
    }
    busy.current = false;
    if (!alive.current) return;
    set(fix ? { state: 'on', fix } : { state: 'refused', reason: 'failed', at: 'slot' });
  }, [set]);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    void (async () => {
      const permission = await locationPermission();
      if (stale || !alive.current) return;
      if (permission === 'granted') void locate();
      else if (permission === 'denied' || permission === 'servicesOff') {
        set({ state: 'refused', reason: permission, at: 'end' });
      } else set({ state: 'ask' });
    })();
    return () => {
      stale = true;
    };
  }, [active, locate, set]);

  const ask = useCallback(() => {
    const from = current.current;
    if (busy.current || (from.state !== 'ask' && from.state !== 'refused')) return;
    busy.current = true;
    set({ state: 'asking', at: from.state === 'refused' ? from.at : 'slot' });
    void (async () => {
      let outcome: PositionOutcome;
      try {
        outcome = await roughPosition();
      } catch {
        outcome = { found: false, reason: 'failed' };
      }
      busy.current = false;
      if (!alive.current) return;
      if (outcome.found) {
        set({ state: 'on', fix: { latitude: outcome.latitude, longitude: outcome.longitude } });
      } else {
        const reason = outcome.reason;
        set({
          state: 'refused',
          reason: reason === 'denied' || reason === 'servicesOff' ? reason : 'failed',
          at: 'end',
        });
      }
    })();
  }, [set]);

  /** Only from the row that asks or a refusal: a fix on, coming or being asked for is left alone. */
  const recheck = useCallback(() => {
    if (!active || busy.current) return;
    const { state } = current.current;
    if (state !== 'ask' && state !== 'refused') return;
    // Held while the permission is read, so a press cannot slip in between the read and the fix.
    busy.current = true;
    void (async () => {
      const permission = await locationPermission();
      busy.current = false;
      if (!alive.current) return;
      const now = current.current.state;
      if (permission === 'granted' && (now === 'ask' || now === 'refused')) void locate();
    })();
  }, [active, locate]);

  useForegroundReturn(recheck);

  const openSettings = useCallback(() => {
    // The rejection is the browser's, where there is no such page: ask instead of doing nothing.
    void Linking.openSettings().catch(() => ask());
  }, [ask]);

  return { location, ask, openSettings, recheck };
}
