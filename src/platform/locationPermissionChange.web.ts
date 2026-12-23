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
 * that has just found the diver. **And only the newest word counts**: a read that was out while the event
 * spoke, or while a later read began, is older than either, and taken after them it would hide the next
 * change (review of PR #222).
 *
 * It says only that something changed. What it is now is `locationPermission`'s to read, as everywhere
 * else, and neither can ask the diver for anything.
 */
export function onLocationPermissionChange(listener: () => void): () => void {
  if (!navigator.permissions?.query) return () => {};
  let stopped = false;
  let last: PermissionState | null = null;
  /** How many reads have begun and events come, to tell a read that something newer has overtaken. */
  let words = 0;
  // Held for as long as somebody listens: a browser may drop a status nothing refers to, and its event
  // with it.
  let status: PermissionStatus | null = null;

  /** `change` when the browser itself says so; else a read, whose first answer is no change. */
  const hear = (state: PermissionState, change: boolean) => {
    if (state === last) return;
    const news = change || last !== null;
    last = state;
    if (news) listener();
  };
  const onChange = () => {
    words += 1;
    if (status !== null) hear(status.state, true);
  };
  const look = () => {
    words += 1;
    const asked = words;
    navigator.permissions.query({ name: 'geolocation' }).then(
      (now) => {
        if (stopped) return;
        if (status === null) {
          status = now;
          status.addEventListener('change', onChange);
        }
        if (asked === words) hear(now.state, false);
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
