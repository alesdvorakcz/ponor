import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type MapPoint } from '../domain/mapSites';
import { grantedPosition, roughPosition, type PositionOutcome } from '../platform/location';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { useForegroundReturn } from './useForegroundReturn';
import { useLocationAccessChange } from './useLocationAccessChange';

/** Why the row that asks is a refusal now: the three sentences it can say. */
export type NearRefusal = 'denied' | 'servicesOff' | 'failed';

export type PickerLocation =
  | { state: 'reading' } // the permission read is out
  | { state: 'locating' } // granted, the fix is coming (the Looking line)
  | { state: 'on'; fix: MapPoint }
  | { state: 'ask' } // undetermined or unknown: the row that asks, in the slot
  | { state: 'asking'; at: 'slot' | 'end' } // pressed, the phone answers (the ring, where the row stood)
  | { state: 'refused'; reason: NearRefusal; at: 'slot' | 'end' };

/** Blocked, or location off for the whole phone: a refusal about a switch stands at the end. */
const switchedOff = (reason: 'denied' | 'servicesOff'): PickerLocation => ({ state: 'refused', reason, at: 'end' });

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
 * | ... and no longer granted by then | as that answer at open        |                              |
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
 * no app state (review of PR #204). A browser that grants for one visit says nothing of it either.
 *
 * **A change made in a browser's address bar is heard as it happens** (`useLocationAccessChange`, #209), and
 * there the row follows it both ways, because the diver has just moved the switch it speaks of: allowed,
 * the page takes a fix; blocked, the row is the refusal at the end; put back to asking, it asks again. A
 * fix already on is left alone here too: it says where the diver was found, and nothing more is read.
 * **A change heard while a read, a fix or a press is out is not lost** (`moved`, review of PR #222): the
 * row that one ends in goes by the switch as it stands then.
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
  /** The switch has been moved since the permission was last read here. */
  const moved = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** The permission as it stands, read again if the switch moves meanwhile, and whether it was moved. */
  const readSwitch = useCallback(async () => {
    let changed = false;
    let permission: LocationPermissionState;
    do {
      changed ||= moved.current;
      moved.current = false;
      permission = await locationPermission();
    } while (moved.current);
    return { permission, changed };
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
    // Blocked, put back to asking, or switched off for the whole phone while the fix was coming (#209):
    // then that is the reason there is none, and *try again* would be the wrong thing to say.
    const permission = fix === null ? (await readSwitch()).permission : 'granted';
    busy.current = false;
    if (!alive.current) return;
    if (fix) set({ state: 'on', fix });
    else if (permission === 'denied' || permission === 'servicesOff') set(switchedOff(permission));
    else if (permission === 'undetermined') set({ state: 'ask' });
    else set({ state: 'refused', reason: 'failed', at: 'slot' });
  }, [readSwitch, set]);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    void (async () => {
      const { permission } = await readSwitch();
      if (stale || !alive.current) return;
      if (permission === 'granted') void locate();
      else if (permission === 'denied' || permission === 'servicesOff') set(switchedOff(permission));
      else set({ state: 'ask' });
    })();
    return () => {
      stale = true;
    };
  }, [active, locate, readSwitch, set]);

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
      // A browser put back to asking ends the press in *denied*, though it is not.
      const now = !outcome.found && moved.current ? (await readSwitch()).permission : null;
      busy.current = false;
      if (!alive.current) return;
      if (outcome.found) {
        set({ state: 'on', fix: { latitude: outcome.latitude, longitude: outcome.longitude } });
        return;
      }
      const { reason } = outcome;
      const aboutSwitch = reason === 'denied' || reason === 'servicesOff';
      if (now === 'undetermined') set({ state: 'ask' });
      else if (now === 'denied') set(switchedOff(now));
      else if (now === 'granted' && aboutSwitch) void locate();
      else set({ state: 'refused', reason: aboutSwitch ? reason : 'failed', at: 'end' });
    })();
  }, [locate, readSwitch, set]);

  /**
   * Only from the row that asks or a refusal: a fix on, coming or being asked for is left alone.
   * Only when a browser has said that the diver moved the switch does the row follow an answer that is not
   * a yes: a return finds the same refusal it left, or knows no more.
   */
  const recheck = useCallback(() => {
    if (!active || busy.current) return;
    const { state } = current.current;
    if (state !== 'ask' && state !== 'refused') return;
    // Held while the permission is read, so a press cannot slip in between the read and the fix.
    busy.current = true;
    void (async () => {
      const { permission, changed } = await readSwitch();
      busy.current = false;
      if (!alive.current) return;
      const now = current.current.state;
      if (now !== 'ask' && now !== 'refused') return;
      if (permission === 'granted') void locate();
      else if (changed && permission === 'denied') set(switchedOff(permission));
      else if (changed && permission === 'undetermined') set({ state: 'ask' });
    })();
  }, [active, locate, readSwitch, set]);

  useForegroundReturn(recheck);
  useLocationAccessChange(() => {
    moved.current = true;
    recheck();
  });

  const openSettings = useCallback(() => {
    // The rejection is the browser's, where there is no such page: ask instead of doing nothing.
    void Linking.openSettings().catch(() => ask());
  }, [ask]);

  return { location, ask, openSettings, recheck };
}
