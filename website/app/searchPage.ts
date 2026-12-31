/** **What a search finds** (#181, board b181 strip 6b), every word of it, as with the other pages. */
import { foldForMatching } from '@app/domain/search';
import { countryName } from '@app/format/display';

import { countryPath, regionPath } from './address';
import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { calledOf } from './countryCalled';
import { joined, SEPARATOR } from './joined';
import { areasNamed, askable, foldedSites, sitesNamed } from './matching';
import { countryOf, type PlaceLine, placeLine } from './placeWords';
import { text } from './text';
import { marksPath } from './world/projection';

const words = text.searchPage;

/** Rows of a page. */
const HUNDRED = 100;

/** What is searched for; `''` for a text with nothing in it to be found by. */
export function wantedIn(search: URLSearchParams): string {
  const typed = askable(search.get('q') ?? '');
  return foldForMatching(typed) === '' ? '' : typed;
}

const othersOf = ({ altNames }: ListedSite): readonly string[] => altNames;
const nameOf = ({ name }: ListedSite): string | null => name;

/** The sites a page shows, and how many there are. */
export interface Found {
  sites: readonly ListedSite[];
  all: number;
}

/**
 * What the server found, made whole. It gives a hundred places in all, dive centres among them, and a
 * centre that begins with the text comes before every site that holds it further on. A page that says
 * nothing of centres would leave those sites out and not know it. So where there was more than it gave,
 * the sites are found among all of them, by the same rule.
 */
export function foundIn(wanted: string, { sites, more }: { sites: readonly ListedSite[]; more: boolean }, everything: () => readonly ListedSite[]): Found {
  if (!more) return { sites, all: sites.length };
  const its = sitesNamed(foldedSites(everything(), nameOf, othersOf), wanted);
  return { sites: its.slice(0, HUNDRED).map(({ one }) => one), all: its.length };
}

/** The places found, as two paths of dots on the drawn world. */
export interface WorldMarks {
  confirmed: string;
  other: string;
}

export interface SearchView {
  wanted: string;
  title: string;
  heading: string;
  /** What stands under the heading, when it does not say enough. */
  note: string | null;
  areas: PlaceLine[];
  sites: PlaceLine[];
  /** Null when there is nothing to draw. */
  world: WorldMarks | null;
}

function worldOf(sites: readonly ListedSite[]): WorldMarks | null {
  const at = (wanted: boolean) =>
    marksPath(sites.flatMap((site) => (site.latitude === null || site.longitude === null || (site.research === 'verified') !== wanted ? [] : [[site.longitude, site.latitude] as const])));
  const [confirmed, other] = [at(true), at(false)];
  return confirmed === '' && other === '' ? null : { confirmed, other };
}

export function searchView(wanted: string, index: CatalogueIndex, found: Found, near: readonly ListedSite[]): SearchView {
  const area = (what: string, name: string, path: string | null, count: number, other: string | null): PlaceLine[] =>
    path === null ? [] : [{ path, name, about: joined([other && words.alsoCalled(other), what, text.lists.sites(count)], SEPARATOR), depth: null, end: null }];
  const landOf = (code: string) => countryName(code) ?? code;
  const regions = areasNamed(index.regions, ({ name }) => name, () => [], wanted).flatMap(({ one, other }) => area(words.region, one.name, regionPath(one.name), one.sites, other));
  const countries = areasNamed(index.countries, ({ code }) => landOf(code), ({ code }) => calledOf(code), wanted).flatMap(({ one, other }) =>
    area(words.country, landOf(one.code), countryPath(one.code), one.sites, other),
  );

  const regionNames = new Map(index.regions.map(({ id, name }) => [id, name]));
  const line = (site: ListedSite): PlaceLine => {
    const its = placeLine(site, joined([regionNames.get(site.regionId ?? '') ?? null, countryOf(site)], ', '));
    const other = sitesNamed(foldedSites([site], nameOf, othersOf), wanted)[0]?.other ?? null;
    return other === null ? its : { ...its, about: joined([words.alsoCalled(other), its.about], SEPARATOR) };
  };

  const nothing = regions.length + countries.length + found.sites.length === 0;
  const shown = nothing ? near : found.sites;
  const heading = nothing
    ? words.nothing
    : found.all > found.sites.length
      ? words.first(found.sites.length, found.all)
      : joined(
          [
            regions.length === 0 ? null : text.lists.regions(regions.length),
            countries.length === 0 ? null : text.lists.countries(countries.length),
            found.sites.length === 0 ? null : text.lists.diveSites(found.sites.length),
          ],
          words.and,
        );
  return {
    wanted,
    title: `${wanted}: ${nothing ? words.nothing.toLowerCase() : heading.toLowerCase()} · Ponor`,
    heading,
    note: nothing ? (near.length === 0 ? words.nothingText : words.nearest) : found.all > found.sites.length ? words.fewer : null,
    areas: [...regions, ...countries],
    sites: shown.map(line),
    world: worldOf(shown),
  };
}
