import { centrePath, centresPath, countryPath, regionPath, sitePath } from './address';
import type { CatalogueIndex, ListedCentre, ListedSite } from './catalogueLists';
import { ORIGIN } from './origin';
import { textPages } from './textPages';

const { about, contact, privacy } = textPages;
const PAGES = ['/', '/map', '/regions', '/countries', ...[about, contact.en, contact.cs, privacy.en, privacy.cs].map(({ path }) => path)];

/**
 * **Every page of the website for a search engine** (#181), each address once: two regions can share one.
 * An address is made of letters, figures and hyphens (`slugOf`), so nothing in it has to be written
 * otherwise in XML. No dates: the catalogue's short list has none, and a wrong one is worse than none.
 */
export function sitemapOf(index: CatalogueIndex, sites: readonly ListedSite[], centres: readonly ListedCentre[]): string {
  const countries = index.centres.flatMap(({ code }) => countryPath(code) ?? []);
  const paths = new Set([
    ...PAGES, ...index.regions.map(({ name }) => regionPath(name)), ...index.countries.map(({ code }) => countryPath(code)), ...countries.map(centresPath),
    ...sites.map(sitePath), ...centres.map(centrePath),
  ]);
  const urls = [...paths].flatMap((path) => (path === null ? [] : [`<url><loc>${ORIGIN}${path}</loc></url>`]));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('\n')}</urlset>\n`;
}
