import { useLocalSearchParams } from 'expo-router';

import { firstParam } from '../../navigation/placePick';
import GearItemScreen from '../../screens/GearItemScreen';

/**
 * `/gear/new` — adding an item to the diver's gear (#58), from Settings' *Add an item* row or from
 * the dive form's *Add an item* tile. A wrapper for the reason `certification/new.tsx` is one:
 * `GearItemScreen` needs props expo-router cannot hand a route component.
 *
 * `token` is present only when the dive form opened this page (`openNewGearItem`,
 * navigation/gearPick.ts): the page completes it with the new item's id. A param is text in a URL,
 * so the first is taken if it was repeated.
 *
 * **Nothing under `src/app/` carries a test**, by this repo's convention; the behaviour is the
 * screen's, which does.
 */
export default function NewGearRoute() {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  return <GearItemScreen mode="create" token={firstParam(params.token)} />;
}
