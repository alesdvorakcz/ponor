import { useEffect, useRef } from 'react';

import { onLocationPermissionChange } from '../platform/locationPermissionChange';

/**
 * **Location access was changed while the app was in view** (#209), which only a browser can see: its
 * switch is in the address bar. The screens that show the permission read it again on this as well as on a
 * return to the app (`useForegroundReturn`).
 *
 * Kept apart from that hook because sync and the sign-up check listen to it too, and a permission is no
 * reason to run either.
 *
 * One subscription for the life of the caller, calling the latest render's callback, as that hook does.
 */
export function useLocationAccessChange(onChange: () => void): void {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => onLocationPermissionChange(() => latest.current()), []);
}
