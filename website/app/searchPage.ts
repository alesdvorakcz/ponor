/** **What a search finds** (#181, board b181 strip 6b), every word of it, as with the other pages. */
import { alsoCalled, foldForMatching } from '@app/domain/search';
import { countryName } from '@app/format/display';

import { countryPath, regionPath } from './address';
import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { joined, SEPARATOR } from './joined';
import { countryOf, type PlaceLine, placeLine } from './placeWords';
import { text } from './text';
import { marksPath } from './world/projection';

const words = text.searchPage;

/** The server reads no more of a text than this (`website_search`, file 16). */
const LONGEST = 100;

/** What is searched for; `''` for a text with nothing in it to be found by. */
export function wantedIn(search: URLSearchParams): string {
  const typed = (search.get('q') ?? '').replaceAll('\u0000', '').trim().slice(0, LONGEST).trim();
  return foldForMatching(typed) === '' ? '' : typed;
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

/** Those whose name holds the text, those that begin with it first. */
function named<T>(all: readonly T[], nameOf: (one: T) => string, wanted: string): T[] {
  const needle = foldForMatching(wanted);
  const its = all.filter((one) => foldForMatching(nameOf(one)).includes(needle));
  const begins = (one: T) => foldForMatching(nameOf(one)).startsWith(needle);
  return [...its.filter(begins), ...its.filter((one) => !begins(one))];
}

function worldOf(sites: readonly ListedSite[]): WorldMarks | null {
  const at = (wanted: boolean) =>
    marksPath(sites.flatMap((site) => (site.latitude === null || site.longitude === null || (site.research === 'verified') !== wanted ? [] : [[site.longitude, site.latitude] as const])));
  const [confirmed, other] = [at(true), at(false)];
  return confirmed === '' && other === '' ? null : { confirmed, other };
}

export function searchView(wanted: string, index: CatalogueIndex, found: { sites: readonly ListedSite[]; more: boolean }, near: readonly ListedSite[]): SearchView {
  const area = (what: string) => (name: string, path: string | null, count: number): PlaceLine[] =>
    path === null ? [] : [{ path, name, about: joined([what, text.lists.sites(count)], SEPARATOR), depth: null, end: null }];
  const regions = named(index.regions, ({ name }) => name, wanted).flatMap(({ name, sites }) => area(words.region)(name, regionPath(name), sites));
  const countries = named(index.countries, ({ code }) => countryName(code) ?? code, wanted).flatMap(({ code, sites }) => area(words.country)(countryName(code) ?? code, countryPath(code), sites));

  const regionNames = new Map(index.regions.map(({ id, name }) => [id, name]));
  const line = (site: ListedSite): PlaceLine => {
    const its = placeLine(site, joined([regionNames.get(site.regionId ?? '') ?? null, countryOf(site)], ', '));
    const other = alsoCalled(site, wanted);
    return other === null ? its : { ...its, about: joined([words.alsoCalled(other), its.about], SEPARATOR) };
  };

  const nothing = regions.length + countries.length + found.sites.length === 0;
  const shown = nothing ? near : found.sites;
  const heading = nothing
    ? words.nothing
    : found.more
      ? words.first(found.sites.length)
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
    note: nothing ? (near.length === 0 ? words.nothingText : words.nearest) : found.more ? words.fewer : null,
    areas: [...regions, ...countries],
    sites: shown.map(line),
    world: worldOf(shown),
  };
}
