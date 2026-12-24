import { useLocalSearchParams } from 'expo-router';

import { pressedPlaceFrom } from '../../navigation/logDiveLink';
import DiveFormScreen from '../../screens/DiveFormScreen';

// Thin route, matching `[id].tsx`'s own re-export — except `DiveFormScreen` needs props
// expo-router has no way to hand a route component, so a bare `export { default } from ...`
// (which passes none) cannot supply them. This is the smallest wrapper that can: `mode="create"`,
// and the place the address names when the dive was opened from one (#157, `logDiveHref`).
export default function NewDiveRoute() {
  const from = pressedPlaceFrom(useLocalSearchParams<{ site?: string; center?: string }>());
  return <DiveFormScreen mode="create" from={from} />;
}
