import { useLocalSearchParams } from 'expo-router';

import DiveFormScreen from '../../../screens/DiveFormScreen';

/**
 * `/dive/[id]/fill` — the "Fill in" page (issue #40), which will show only what a dive is
 * still missing. For now it renders the ordinary edit form: this route exists so that
 * `fillDiveHref` (navigation/editDiveLink.ts) type-checks against the routes on disk, and a
 * later task switches it to `mode="fill"`.
 *
 * A thin route shaped like `edit.tsx`: `diveId` is read the way `DiveDetailScreen` reads its
 * own, taking the first of a repeated param.
 */
export default function FillDiveRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return <DiveFormScreen mode="edit" diveId={id} />;
}
