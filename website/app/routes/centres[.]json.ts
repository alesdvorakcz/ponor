import { CatalogueUnavailable } from '../catalogue';
import { centresFileOf } from '../centresFileMade';
import { catalogueEnv } from '../context';
import { everything } from '../everything';
import type { Route } from './+types/centres[.]json';

/** Every dive centre in one file, for the map page. Kept as a page is (`answerHeaders.ts`). */
export async function loader({ context }: Route.LoaderArgs) {
  try {
    const { index, centres } = await everything(context.get(catalogueEnv));
    return Response.json(centresFileOf(index, centres()));
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return Response.json(null, { status: 503 });
  }
}
