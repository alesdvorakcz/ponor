import type { onLocationPermissionChange as nativeChange } from './locationPermissionChange';

/**
 * **The browser's half of a permission changed in view** (#209): the diver allows or blocks location in
 * the address bar, and the page stays in front of them the whole time, so no return to the app happens.
 *
 * Heard in two ways:
 * - the permission's own `change` event;
 * - a fresh read when the window gets the focus back, as it does once the address bar's panel closes, for
 *   a browser that keeps the event to itself.
 *
 * **Only an answer that differs from the last one is a change.** Both ways may tell of the same change,
 * and the window gets the focus back for many other reasons. A browser may also grant location for one
 * visit and go on answering `prompt`. Taken for news on every focus, that would put out the dot of a map
 * that has just found the diver.
 *
 * It says only that something changed. What it is now is `locationPermission`'s to read, as everywhere
 * else, and neither can ask the diver for anything.
 */
export function onLocationPermissionChange(listener: () => void): () => void {
  if (!navigator.permissions?.query) return () => {};
  let stopped = false;
  let last: PermissionState | null = null;
  // Held for as long as somebody listens: a browser may drop a status nothing refers to, and its event
  // with it.
  let status: PermissionStatus | null = null;

  const hear = (state: PermissionState) => {
    if (stopped || state === last) return;
    const first = last === null;
    last = state;
    if (!first) listener();
  };
  const onChange = () => {
    if (status !== null) hear(status.state);
  };
  const look = () => {
    navigator.permissions.query({ name: 'geolocation' }).then(
      (now) => {
        if (stopped) return;
        if (status === null) {
          status = now;
          status.addEventListener('change', onChange);
        }
        hear(now.state);
      },
      // A browser that cannot say has said nothing.
      () => {},
    );
  };

  look();
  window.addEventListener('focus', look);
  return () => {
    stopped = true;
    status?.removeEventListener('change', onChange);
    window.removeEventListener('focus', look);
  };
}

/** The same contract as the phone's file, or `tsc` fails here. */
type Assert<T extends true> = T;
export type WebChangeMatchesNative = Assert<typeof onLocationPermissionChange extends typeof nativeChange ? true : false>;
