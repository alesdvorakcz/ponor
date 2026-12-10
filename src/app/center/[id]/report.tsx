import { useLocalSearchParams } from 'expo-router';

import ReportScreen from '../../../screens/ReportScreen';

/**
 * `/center/[id]/report` — the report page (#57): a public centre's ⋯ sheet sends the diver here. A wrapper, as
 * `suggest.tsx` is, since the screen needs `kind` and expo-router cannot hand a route component one;
 * `id` is read in the `Array.isArray` shape every `[id]` route reads it.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
export default function CenterReportRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return <ReportScreen kind="center" id={id ?? ''} />;
}
