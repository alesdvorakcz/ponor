import { CatalogueUnavailable, askCatalogue } from '../catalogue';
import { readIndex, readPlaces } from '../catalogueLists';
import { catalogueEnv } from '../context';
import { placesFileOf } from '../placesFileMade';
import type { Route } from './+types/places[.]json';

/** Every site in one file, for the map page and the search field. Kept as a page is (`answerHeaders.ts`). */
export async function loader({ context }: Route.LoaderArgs) {
  const env = context.get(catalogueEnv);
  try {
    const [index, places] = await Promise.all([askCatalogue(env, 'website_index', {}), askCatalogue(env, 'website_places', {})]);
    return Response.json(placesFileOf(readIndex(index), readPlaces(places)));
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return Response.json(null, { status: 503 });
  }
}
