import { foldForMatching } from '@app/domain/search';
import { data, redirect } from 'react-router';

import { answered, ledTo, nobody } from './answer';
import { centresPath, countryPath, regionPath } from './address';
import { askCatalogue, type CatalogueEnv } from './catalogue';
import { type CatalogueIndex, type ListedSite, readCentres, readIndex, readPlaces } from './catalogueLists';
import { centresView } from './centresPage';
import { countryAt, leadsTo, readAsked, regionsAt } from './listAddress';
import { sitesView } from './listPage';
import { countryOf } from './placeWords';

/** A region or a country an address stands for: what it is called and which sites are its. */
interface List {
  path: string;
  name: string;
  /** What `website_places` is asked, once for each region at the address. */
  of: { p_region?: string; p_country?: string }[];
  /** How many dive centres it has; a region has none of its own. */
  centres: number;
}

const LISTS: Record<'regions' | 'countries', (param: string, index: CatalogueIndex) => List | null> = {
  regions: (param, { regions }) => {
    const its = regionsAt(param, regions);
    const [first] = its;
    const path = first === undefined ? null : regionPath(first.name);
    return first === undefined || path === null ? null : { path, name: first.name, of: its.map(({ id }) => ({ p_region: id })), centres: 0 };
  },
  countries: (param, { countries, centres }) => {
    const code = countryAt(param, countries);
    const [path, name] = code === null ? [null, null] : [countryPath(code), countryOf({ country: code })];
    return code === null || path === null || name === null ? null : { path, name, of: [{ p_country: code }], centres: centres.find((one) => one.code === code)?.centres ?? 0 };
  },
};

/** What the page of a region's or a country's sites is made of. */
export const sitesAnswer = (from: 'regions' | 'countries', param: string, url: URL, env: CatalogueEnv) =>
  answered(async () => {
    const asked = readAsked(url.searchParams);
    if (asked === null) return nobody();
    const index = readIndex(await askCatalogue(env, 'website_index', {}));
    const list = LISTS[from](param, index);
    if (list === null) {
      // Its dive centres have a page. Not for good: with its first site it has this one too.
      const code = from === 'countries' ? countryAt(param, index.centres) : null;
      const path = code === null ? null : countryPath(code);
      return path === null ? nobody() : redirect(centresPath(path), 302);
    }
    const right = leadsTo(url, list.path, asked);
    if (right !== null) return ledTo(right);

    const answers = await Promise.all(list.of.map(async (its) => readPlaces(await askCatalogue(env, 'website_places', its))));
    // Each comes by name; two together are put in that order again.
    const byName = ({ name }: ListedSite) => foldForMatching(name ?? '');
    const sites = answers.length === 1 ? answers.flat() : answers.flat().sort((a, b) => (byName(a) < byName(b) ? -1 : byName(a) > byName(b) ? 1 : 0));
    const view = sitesView({ sites, asked, path: list.path, name: list.name, from, regionNames: new Map(index.regions.map(({ id, name }) => [id, name])), centres: list.centres });
    return view === null ? nobody() : data({ kind: 'sites' as const, view });
  });

/** What the page of a country's dive centres is made of. */
export const centresAnswer = (param: string, url: URL, env: CatalogueEnv) =>
  answered(async () => {
    const asked = readAsked(url.searchParams);
    if (asked === null || asked.kind !== null) return nobody();
    const index = readIndex(await askCatalogue(env, 'website_index', {}));
    const code = countryAt(param, index.centres);
    const [path, name] = code === null ? [null, null] : [countryPath(code), countryOf({ country: code })];
    if (code === null || path === null || name === null) return nobody();
    const right = leadsTo(url, centresPath(path), asked);
    if (right !== null) return ledTo(right);

    const answer = await askCatalogue(env, 'website_places', { p_country: code });
    const view = centresView({ centres: readCentres(answer), sites: readPlaces(answer), page: asked.page, path, name });
    return view === null ? nobody() : data({ kind: 'centres' as const, view });
  });
