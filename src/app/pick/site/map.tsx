import PlacePickerMapScreen from '../../../screens/PlacePickerMapScreen';

/**
 * `/pick/site/map` — *Choose on the map*, pushed over the site picker by its list's first row, or by
 * a place card's *Show on map ›* with that place as `chosen` (issue #161).
 *
 * A wrapper rather than a bare re-export, for `pick/site.tsx`'s reason: the screen needs a `kind`
 * prop expo-router has no way to hand a route component. The form's request travels as the `token`
 * param, which the screen reads itself, with `chosen` and `depth`.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
export default function PickSiteMapRoute() {
  return <PlacePickerMapScreen kind="site" />;
}
