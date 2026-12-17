import PlacePickerMapScreen from '../../../screens/PlacePickerMapScreen';

/**
 * `/pick/center/map` — *Choose on the map*, the `/pick/site/map` route's twin over the centre picker
 * (issue #161). `center`, as `/pick/center` is.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
export default function PickCenterMapRoute() {
  return <PlacePickerMapScreen kind="center" />;
}
