/**
 * **The folder the app stands in on its domain**: `/app` in the web app as it is published
 * (`ponor.app/app`, #229), and nothing on a development server and on a phone, where no address is made
 * with it. Expo puts the folder before the addresses it writes itself (the router's, the bundles', the
 * assets'); this is for the few the app writes by hand.
 *
 * `scripts/web/export.mjs` says which folder it is. Expo writes the value in place of this name when
 * it builds, so it must stay written whole.
 */
export function webBase(): string {
  return process.env.EXPO_BASE_URL ?? '';
}
