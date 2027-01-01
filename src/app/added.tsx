export { default } from '../screens/AddedPlacesScreen';

/**
 * `/added` — the sites and centres the diver added, by where each stands (#150), pushed over the tab bar
 * exactly as `/sites` and `/centers` are and for the same reason: its field rides the keyboard, and on a tab
 * screen there is a native tab bar between the two.
 *
 * A sibling of `search.tsx` outside the `(tabs)` group. Opened from the search page while nothing is typed.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
