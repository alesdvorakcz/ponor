import { askCatalogue, type CatalogueEnv, CatalogueUnavailable } from './catalogue';
import { type CatalogueIndex, type ListedCentre, type ListedSite, readCentres, readIndex, readPlaces } from './catalogueLists';

/** The two are asked at once, so an import can have changed a few sites between them. */
const NEARLY_ALL = 0.9;

/**
 * **How much there is, and every site**, for what is made of the whole catalogue: the front page, the file
 * of all sites and the sitemap. A list much shorter than what was counted is no answer: the front page would
 * lose its world without a word, and a sitemap would tell a search engine that the rest is gone.
 */
export async function everything(env: CatalogueEnv): Promise<{ index: CatalogueIndex; sites: ListedSite[]; centres: () => ListedCentre[] }> {
  const [index, answer] = await Promise.all([askCatalogue(env, 'website_index', {}).then(readIndex), askCatalogue(env, 'website_places', {})]);
  const sites = readPlaces(answer);
  if (sites.length < index.sites * NEARLY_ALL) throw new CatalogueUnavailable(`website_places gave ${sites.length} sites of ${index.sites}`);
  // Read only for the sitemap and the file of all centres: the front page and the file of all sites are made without them.
  const centres = () => {
    const [its, counted] = [readCentres(answer), index.centres.reduce((sum, country) => sum + country.centres, 0)];
    if (its.length < counted * NEARLY_ALL) throw new CatalogueUnavailable(`website_places gave ${its.length} centres of ${counted}`);
    return its;
  };
  return { index, sites, centres };
}
