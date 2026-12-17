import PlacePositionScreen from '../../screens/PlacePositionScreen';

/**
 * `/pick/position` — *Where is the site?* / *Where is the centre?*, pushed over the create page by
 * its *Set position* card or *Position* row (`navigation/positionPick.ts`'s `openPositionPicker`,
 * issue #30; *Choose on map* until #162). The request travels as the `token` param, which the
 * screen reads itself.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
export default function PickPositionRoute() {
  return <PlacePositionScreen />;
}
