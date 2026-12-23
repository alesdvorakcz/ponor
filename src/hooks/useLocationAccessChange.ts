import { useEffect, useRef } from 'react';

import { onLocationPermissionChange } from '../platform/locationPermissionChange';

/**
 * **Location access was changed while the app was in view** (#209), which only a browser can see: its
 * switch is in the address bar. What shows the permission reads it again on this as well as on a return to
 * the app (`useForegroundReturn`): the row on Preferences, and through `useLook` the maps and the picker.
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
