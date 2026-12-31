import { CatalogueUnavailable } from '../catalogue';
import { catalogueEnv } from '../context';
import { everything } from '../everything';
import { sitemapOf } from '../sitemap';
import type { Route } from './+types/sitemap[.]xml';

/** Kept as a page is (`answerHeaders.ts`). None at all rather than a shorter one, which would say that the rest is gone. */
export async function loader({ context }: Route.LoaderArgs) {
  try {
    const { index, sites, centres } = await everything(context.get(catalogueEnv));
    return new Response(sitemapOf(index, sites, centres()), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return new Response(null, { status: 503 });
  }
}
