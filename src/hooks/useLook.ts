import { useCallback, useRef } from 'react';

import { type PositionOutcome, type PositionRefusal } from '../platform/location';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { useLocationAccessChange } from './useLocationAccessChange';

/**
 * Whether a refusal is a word on the **permission**, as against on the fix: a switch moved afterwards
 * outdates these, and only these (final review of #162).
 */
export const aboutPermission = (reason: PositionRefusal): reason is 'denied' | 'servicesOff' =>
  reason === 'denied' || reason === 'servicesOff';

/** The phone's answer, and how the switch stands if it was moved during the look that gave it; null if not. */
export interface Looked {
  outcome: PositionOutcome;
  now: LocationPermissionState | null;
}

/**
 * **One look for the diver, in a browser whose switch may be moved while it looks** (#209, review of
 * PR #222). One owner for the three that ask: *Show where I am* (`useLocate`), a map's opening
 * (`useMapOpening`) and the picker's row (`usePickerLocation`). On a phone the switch is in Settings and
 * nothing is heard, so it is one call of `find`.
 *
 * A moved switch is often what ended the look: a browser put back to asking answers *denied*, though it
 * is not. So the switch is read again before the answer is given, and comes with it (`now`).
 *
 * **Allowed meanwhile and refused all the same, it looks once more** (once for each time it was allowed),
 * which asks nothing now. The first answer may be about the switch as it was; the next is not, so that
 * one stands. *Denied* is what a browser says whose own access the system has switched off, whatever it
 * allows the page. (A browser that refuses before it tells of the change gives no reason to look again,
 * and its late word reads as a switch allowed after the refusal.)
 *
 * **Blocked meanwhile, a look that brings nothing was refused**, whatever it says itself.
 *
 * `wanted` is whether anybody still waits: nothing is looked for again on a page that was left.
 */
export function useLook(onMoved?: () => void): {
  look: (find: () => Promise<PositionOutcome>, wanted: () => boolean) => Promise<Looked>;
  /** The switch as it stands, read again if it moves meanwhile, and whether it was moved since the last read. */
  readSwitch: () => Promise<{ permission: LocationPermissionState; changed: boolean }>;
} {
  /** The switch has been moved since it was last read here, or since the look that is out began. */
  const moved = useRef(false);
  useLocationAccessChange(() => {
    moved.current = true;
    onMoved?.();
  });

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

  const look = useCallback(
    async (find: () => Promise<PositionOutcome>, wanted: () => boolean): Promise<Looked> => {
      for (;;) {
        moved.current = false;
        let outcome: PositionOutcome;
        try {
          outcome = await find();
        } catch {
          outcome = { found: false, reason: 'failed' };
        }
        if (!moved.current) return { outcome, now: null };
        const { permission } = await readSwitch();
        if (!outcome.found && permission === 'denied') outcome = { found: false, reason: 'denied' };
        const again = !outcome.found && aboutPermission(outcome.reason) && permission === 'granted' && wanted();
        if (!again) return { outcome, now: permission };
      }
    },
    [readSwitch],
  );

  return { look, readSwitch };
}
