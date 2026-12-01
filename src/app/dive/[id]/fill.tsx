import { useLocalSearchParams } from 'expo-router';

import DiveFormScreen from '../../../screens/DiveFormScreen';

/**
 * `/dive/[id]/fill` — the *Fill in* page (issue #40): the dive form in `mode="fill"`, asking an
 * unfinished dive only for what it is missing and what the diver usually adds, until the diver
 * opens the full form. The dive page's *Fill in what's missing* card pushes it
 * (`fillDiveHref`, navigation/editDiveLink.ts).
 *
 * A thin route shaped like `edit.tsx`, for that file's reason: `DiveFormScreen` needs props
 * expo-router cannot hand a route component, so `mode` is fixed here and `diveId` is read the way
 * `DiveDetailScreen` reads its own, taking the first of a repeated param.
 */
export default function FillDiveRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return <DiveFormScreen mode="fill" diveId={id} />;
}
