import { useLocalSearchParams } from 'expo-router';

import { firstParam } from '../../navigation/placePick';
import GearItemScreen from '../../screens/GearItemScreen';

/**
 * `/gear/[id]` — one item of the diver's gear (#58), opened from its row on Settings. Stacked on
 * Settings rather than a tab, as `certification/[id].tsx` is; the first of a repeated `id` param
 * is taken, as every `[id]` route here does. Nothing under `src/app/` carries a test.
 */
export default function GearRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  return <GearItemScreen mode="edit" gearId={firstParam(params.id)} />;
}
