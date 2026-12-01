import { useLocalSearchParams } from 'expo-router';

import { firstParam } from '../../../navigation/placePick';
import AddProfileScreen from '../../../screens/AddProfileScreen';

/**
 * `/dive/[id]/profile` — the *Add profile* page (issue #25): what one read dive-computer file
 * would change on the dive, before it changes anything. The dive page pushes it once the file is
 * read and checked (`addProfileHref`, navigation/editDiveLink.ts), with the file itself held in
 * `navigation/profilePick.ts` under `token`.
 *
 * A thin route shaped like `fill.tsx`: the screen takes props, and both params are read here,
 * the first of a repeated one.
 */
export default function AddProfileRoute() {
  const params = useLocalSearchParams<{ id?: string | string[]; token?: string | string[] }>();
  return <AddProfileScreen diveId={firstParam(params.id)} token={firstParam(params.token)} />;
}
