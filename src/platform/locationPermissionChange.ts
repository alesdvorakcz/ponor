/**
 * **The permission changed while the app was in view** (#209). Only a browser can say so
 * (`locationPermissionChange.web.ts`): its switch is in the page's own address bar. On a phone the switch
 * is in the system's Settings, so a change always comes with a return to the app, which
 * `hooks/useForegroundReturn.ts` hears.
 *
 * Answers the way to stop listening.
 */
export function onLocationPermissionChange(_listener: () => void): () => void {
  return () => {};
}
