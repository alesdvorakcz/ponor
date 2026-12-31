import { askCatalogue, type CatalogueEnv, CatalogueUnavailable } from './catalogue';
import { type CatalogueIndex, type ListedSite, readIndex, readPlaces } from './catalogueLists';

/** The two are asked at once, so an import can have changed a few sites between them. */
const NEARLY_ALL = 0.9;

/**
 * **How much there is, and every site**, for what is made of the whole catalogue: the front page, the file
 * of all sites and the sitemap. A list much shorter than what was counted is no answer: the front page would
 * lose its world without a word, and a sitemap would tell a search engine that the rest is gone.
 */
export async function everything(env: CatalogueEnv): Promise<{ index: CatalogueIndex; sites: ListedSite[] }> {
  const [index, sites] = await Promise.all([askCatalogue(env, 'website_index', {}).then(readIndex), askCatalogue(env, 'website_places', {}).then(readPlaces)]);
  if (sites.length < index.sites * NEARLY_ALL) throw new CatalogueUnavailable(`website_places gave ${sites.length} sites of ${index.sites}`);
  return { index, sites };
}
