export { default } from '../screens/DiveSitesScreen';

/**
 * `/sites` — §2.3's sites directory, browsed and searched, pushed over the tab bar exactly as
 * `/centers` and `/search` are and for the same reason: its field rides the keyboard, and on a tab
 * screen there is a native tab bar between the two.
 *
 * A sibling of `centers.tsx` and `search.tsx` outside the `(tabs)` group. Opened from
 * the search page while nothing is typed (#160) and from a site's page, narrowed to its region.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
