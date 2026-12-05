export { default } from '../screens/RegionsScreen';

/**
 * `/regions` — the Sites directory's list of regions (#93, strip 8), opened from its *Region* pill
 * and handing the choice back to `/sites` as its `region` param. A sibling of `sites.tsx` outside the
 * `(tabs)` group, pushed over the tab bar as the directory is.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
