import { useLocalSearchParams } from 'expo-router';

import NewPlaceScreen from '../../../screens/NewPlaceScreen';

/**
 * `/center/[id]/suggest` — the New place form on an existing center, in its `suggest` mode (#54): the page's top
 * row sends the diver here. A wrapper rather than a re-export, for `center/new.tsx`'s reason (the
 * screen needs `kind` and `mode`, which expo-router cannot hand a route component); `id` is read
 * in the `Array.isArray` shape every `[id]` route reads it, since the param can come back as
 * `string[]`.
 *
 * **Nothing under `src/app/` carries a test** — expo-router sweeps this tree into the bundle.
 */
export default function CenterSuggestRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return <NewPlaceScreen kind="center" mode="suggest" id={id} />;
}
