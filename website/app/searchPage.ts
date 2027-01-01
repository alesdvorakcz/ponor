/** **What a search finds** (#181, board b181 strip 6b), every word of it, as with the other pages. */
import { foldForMatching } from '@app/domain/search';
import { countryName } from '@app/format/display';

import { centrePath, centresPath, countryPath, regionPath } from './address';
import type { CatalogueIndex, ListedCentre, ListedSite } from './catalogueLists';
import { centreNamed, servicesOf } from './centreWords';
import { calledOf } from './countryCalled';
import { counted, joined, orNull, SEPARATOR } from './joined';
import { areasNamed, askable, foldedSites, sitesNamed } from './matching';
import { countryOf, type PlaceLine, placeLine } from './placeWords';
import { text } from './text';
import { marksOf, type WorldMarks } from './world/marks';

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

/** The sites and the dive centres a page shows, and how many there are. */
export interface Found {
  sites: readonly ListedSite[];
  all: number;
  centres: readonly ListedCentre[];
  allCentres: number;
}

/**
 * What the server found, made whole. It gives a hundred places in all, dive centres among them, and a
 * centre that begins with the text comes before every site that holds it further on. So where there was
 * more than it gave, both are found among all of them, by the same rule, and each has a hundred of its own.
 */
export function foundIn(
  wanted: string,
  { sites, centres, more }: { sites: readonly ListedSite[]; centres: readonly ListedCentre[]; more: boolean },
  everything: () => { sites: readonly ListedSite[]; centres: readonly ListedCentre[] },
): Found {
  if (!more) return { sites, all: sites.length, centres, allCentres: centres.length };
  const all = everything();
  const its = sitesNamed(foldedSites(all.sites, nameOf, othersOf), wanted);
  const theirs = sitesNamed(foldedSites(all.centres, ({ name }) => name, () => []), wanted);
  const hundred = <T>(found: readonly { one: T }[]) => found.slice(0, HUNDRED).map(({ one }) => one);
  return { sites: hundred(its), all: its.length, centres: hundred(theirs), allCentres: theirs.length };
}

export interface SearchView {
  wanted: string;
  title: string;
  heading: string;
  /** What stands under the heading, when it does not say enough. */
  note: string | null;
  areas: PlaceLine[];
  sites: PlaceLine[];
  /** After the sites, under a heading of their own. */
  centres: { note: string | null; places: PlaceLine[] } | null;
  /** Null when there is nothing to draw. */
  world: WorldMarks | null;
}

export function searchView(wanted: string, index: CatalogueIndex, found: Found, near: readonly ListedSite[]): SearchView {
  const area = (what: string, name: string, path: string | null, count: string, other: string | null): PlaceLine[] =>
    path === null ? [] : [{ path, name, about: joined([other && words.alsoCalled(other), what, count], SEPARATOR), depth: null, end: null }];
  const landOf = (code: string) => countryName(code) ?? code;
  const regions = areasNamed(index.regions, ({ name }) => name, () => [], wanted).flatMap(({ one, other }) => area(words.region, one.name, regionPath(one.name), text.lists.sites(one.sites), other));
  // A country we know no site in is found by its dive centres, which have its only page.
  const withSites = new Set(index.countries.map(({ code }) => code));
  const lands = [...index.countries.map(({ code, sites }) => ({ code, sites, centres: 0 })), ...index.centres.filter(({ code }) => !withSites.has(code)).map((one) => ({ ...one, sites: 0 }))];
  const countries = areasNamed(lands, ({ code }) => landOf(code), ({ code }) => calledOf(code), wanted).flatMap(({ one: { code, sites, centres }, other }) => {
    const path = countryPath(code);
    return area(words.country, landOf(code), path !== null && sites === 0 ? centresPath(path) : path, sites === 0 ? text.centre.many(centres) : text.lists.sites(sites), other);
  });

  const regionNames = new Map(index.regions.map(({ id, name }) => [id, name]));
  const line = (site: ListedSite): PlaceLine => {
    const its = placeLine(site, joined([regionNames.get(site.regionId ?? '') ?? null, countryOf(site)], ', '));
    const other = sitesNamed(foldedSites([site], nameOf, othersOf), wanted)[0]?.other ?? null;
    return other === null ? its : { ...its, about: joined([words.alsoCalled(other), its.about], SEPARATOR) };
  };

  const nothing = regions.length + countries.length + found.sites.length + found.centres.length === 0;
  const shown = nothing ? near : found.sites;
  const heading = nothing
    ? words.nothing
    : found.all > found.sites.length
      ? counted([words.first(found.sites.length, found.all), found.allCentres === 0 ? null : text.centre.many(found.allCentres)], words.and)
      : counted(
          [
            regions.length === 0 ? null : text.lists.regions(regions.length),
            countries.length === 0 ? null : text.lists.countries(countries.length),
            found.sites.length === 0 ? null : text.lists.diveSites(found.sites.length),
            found.allCentres === 0 ? null : text.centre.many(found.allCentres),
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
    centres:
      found.centres.length === 0
        ? null
        : {
            note: found.allCentres > found.centres.length ? words.firstCentres(found.centres.length, found.allCentres) : null,
            places: found.centres.map((centre) => ({ path: centrePath(centre), name: centreNamed(centre.name), about: orNull(joined([countryOf(centre), servicesOf(centre)], SEPARATOR)), depth: null, end: null })),
          },
    world: marksOf(shown),
  };
}
