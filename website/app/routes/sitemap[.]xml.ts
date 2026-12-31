import { CatalogueUnavailable, askCatalogue } from '../catalogue';
import { readIndex, readPlaces } from '../catalogueLists';
import { catalogueEnv } from '../context';
import { sitemapOf } from '../sitemap';
import type { Route } from './+types/sitemap[.]xml';

/** Kept as a page is (`answerHeaders.ts`). None at all rather than a shorter one, which would say that the rest is gone. */
export async function loader({ context }: Route.LoaderArgs) {
  const env = context.get(catalogueEnv);
  try {
    const [index, places] = await Promise.all([askCatalogue(env, 'website_index', {}), askCatalogue(env, 'website_places', {})]);
    return new Response(sitemapOf(readIndex(index), readPlaces(places)), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return new Response(null, { status: 503 });
  }
}
