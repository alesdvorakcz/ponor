import { CatalogueUnavailable } from '../catalogue';
import { catalogueEnv } from '../context';
import { everything } from '../everything';
import { placesFileOf } from '../placesFileMade';
import type { Route } from './+types/places[.]json';

/** Every site in one file, for the map page and the search field. Kept as a page is (`answerHeaders.ts`). */
export async function loader({ context }: Route.LoaderArgs) {
  try {
    const { index, sites } = await everything(context.get(catalogueEnv));
    return Response.json(placesFileOf(index, sites));
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return Response.json(null, { status: 503 });
  }
}
