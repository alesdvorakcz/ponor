/**
 * **What the lists say** (#181, board b181 strips 5a to 5c): all the regions, all the countries, and the
 * sites of one of them. As with a site's page (`sitePage.ts`), the Worker makes every word and the
 * browser only lays them out.
 */
import { foldForMatching } from '@app/domain/search';
import { SITE_TYPE_VALUES, type SiteType } from '@app/domain/types';
import { wordsOf } from '@app/domain/words';
import { countryName, formatPlaceToken } from '@app/format/display';

import { centresPath, countryPath, regionPath } from './address';
import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { breadcrumbs } from './head';
import { joined, lower } from './joined';
import { type AskedOfList, listAddress } from './listAddress';
import { placesMapData, type PlacesMapData } from './map/placesMapData';
import { ORIGIN } from './origin';
import { countryOf, type PlaceLine, placeLine } from './placeWords';
import { inParts } from './regionParts';
import { text } from './text';

const words = text.lists;
/** A code nobody has a name for is written as it stands. */
const landOf = (code: string): string => countryName(code) ?? code;

/** Rows of a page. */
export const HUNDRED = 100;

export interface Page {
  address: string;
  title: string;
  summary: string;
  structured: object[];
  crumbs: { text: string; path: string | null }[];
  heading: string;
}

/** A region or a country, and how many sites it has. Without a path when its name leaves no address. */
export interface ListLink {
  name: string;
  path: string | null;
  count: string;
}

/** A country's two lists, and which of them stands here. */
export interface ListSwitch {
  sites: { count: string; path: string };
  centres: { count: string; path: string };
  shown: 'sites' | 'centres';
}

/** From a country's sites to its centres and back; null where it has only one of the two. */
export const switchOf = (path: string, sites: number, centres: number, shown: ListSwitch['shown']): ListSwitch | null =>
  sites === 0 || centres === 0 ? null : { sites: { count: text.lists.count(sites), path }, centres: { count: text.lists.count(centres), path: centresPath(path) }, shown };

const SITES = { text: text.allSites, path: '/map' };

export function page(path: string, crumbs: Page['crumbs'], heading: string, title: string, summary: string): Page {
  const address = ORIGIN + path;
  return { address, title: `${title} · Ponor`, summary, structured: [breadcrumbs(crumbs, { text: heading, address })], crumbs, heading };
}

export interface RegionsView extends Page {
  about: string;
  parts: { name: string; count: string; sites: string; regions: ListLink[] }[];
}

export function regionsView(index: CatalogueIndex): RegionsView {
  const without = index.sites - index.regions.reduce((sum, region) => sum + region.sites, 0);
  return {
    ...page('/regions', [SITES], words.regions(index.regions.length), text.regions, words.regionsSummary),
    about: joined([words.whatRegions, without > 0 ? words.inNoRegion(without) : null], ' '),
    parts: inParts(index.regions).map((part) => ({
      name: part.name,
      count: words.regions(part.regions.length),
      sites: words.sites(part.sites),
      regions: part.regions.map((region) => ({ name: region.name, path: regionPath(region.name), count: words.count(region.sites) })),
    })),
  };
}

export interface CountriesView extends Page {
  about: string;
  letters: { letter: string; countries: ListLink[] }[];
  /** Those with dive centres and no site we know: they have no page of sites to lead to. */
  onlyCentres: ListLink[];
}

export function countriesView(index: CatalogueIndex): CountriesView {
  const inOrder = (countries: { code: string; path: string | null; count: number }[]) =>
    countries
      .map(({ code, path, count }) => ({ name: landOf(code), path, count: words.count(count), folded: foldForMatching(landOf(code)) }))
      .sort((a, b) => (a.folded < b.folded ? -1 : a.folded > b.folded ? 1 : 0));
  const countries = inOrder(index.countries.map(({ code, sites }) => ({ code, path: countryPath(code), count: sites })));
  const withSites = new Set(index.countries.map(({ code }) => code));
  const others = index.centres.flatMap(({ code, centres }) => {
    const path = withSites.has(code) ? null : countryPath(code);
    return path === null ? [] : [{ code, path: centresPath(path), count: centres }];
  });
  const letters = new Map<string, ListLink[]>();
  for (const { folded, ...country } of countries) {
    const letter = folded.slice(0, 1).toUpperCase();
    letters.set(letter, [...(letters.get(letter) ?? []), country]);
  }
  return {
    ...page('/countries', [SITES], words.countries(countries.length), text.countries, words.countriesSummary),
    about: words.whatCountries(index.sites),
    letters: [...letters].map(([letter, its]) => ({ letter, countries: its })),
    onlyCentres: inOrder(others).map(({ name, path, count }) => ({ name, path, count })),
  };
}

export interface SitesView extends Page {
  /** A list narrowed to a kind says what the whole one says, and is not offered to search engines. */
  repeats: boolean;
  /** To the country's dive centres. */
  switch: ListSwitch | null;
  figures: string;
  /** A region's countries, the one with the most sites first. */
  countries: ListLink[];
  kinds: { word: string; count: string; path: string; chosen: boolean }[];
  groups: { title: string | null; note: string | null; places: PlaceLine[] }[];
  /** Every site of the list and of the kind asked for, on whichever page it stands. */
  map: PlacesMapData | null;
  /** Tells the map of these sites from one of others: the next hundred of a list has the same. */
  mapKey: string;
  before: string | null;
  next: { path: string; text: string } | null;
}

interface SitesOf {
  sites: readonly ListedSite[];
  asked: AskedOfList;
  /** The list's own address and name, and the list of lists it is in. */
  path: string;
  name: string;
  from: 'regions' | 'countries';
  regionNames: ReadonlyMap<string, string>;
  /** How many dive centres the country has. */
  centres?: number;
}

const isConfirmed = (site: ListedSite): boolean => site.research === 'verified';

/** *Egypt, Sudan and Jordan*. */
const listOf = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Null for a part of the list there is nothing in: a page nobody has. */
export function sitesView({ sites, asked, path, name, from, regionNames, centres = 0 }: SitesOf): SitesView | null {
  const ofKind = asked.kind === null ? sites : sites.filter((site) => site.siteTypes.includes(asked.kind as SiteType));
  // A region's sites are read by name. A country's begin with the ones somebody confirmed.
  const apart = from === 'countries';
  const inOrder = apart ? [...ofKind.filter(isConfirmed), ...ofKind.filter((site) => !isConfirmed(site))] : ofKind;
  const start = (asked.page - 1) * HUNDRED;
  const shown = inOrder.slice(start, start + HUNDRED);
  if (shown.length === 0) return null;

  const whereIs = (site: ListedSite) => (from === 'regions' ? countryOf(site) : (regionNames.get(site.regionId ?? '') ?? null));
  // Said on each row only where it tells one from another.
  const several = new Set(sites.flatMap((site) => whereIs(site) ?? [])).size > 1;
  const lineOf = (site: ListedSite, unconfirmed = false) => placeLine(site, several ? whereIs(site) : null, null, { unconfirmed });
  const lines = (list: readonly ListedSite[], unconfirmed = false) => list.map((site) => lineOf(site, unconfirmed));
  const [confirmed, others] = [shown.filter(isConfirmed), shown.filter((site) => !isConfirmed(site))];
  const groups = apart
    ? [
        // Alone they need no heading: the figures above have said that all are confirmed.
        ...(confirmed.length === 0 ? [] : [{ title: ofKind.every(isConfirmed) ? null : words.confirmedOnes, note: null, places: lines(confirmed) }]),
        ...(others.length === 0 ? [] : [{ title: words.otherOnes, note: words.otherOnesText, places: lines(others, true) }]),
      ]
    : [{ title: null, note: null, places: lines(shown) }];

  const tally = <T>(keys: readonly T[]) => [...keys.reduce((found, key) => found.set(key, (found.get(key) ?? 0) + 1), new Map<T, number>())].sort((a, b) => b[1] - a[1]);
  const countries = from === 'regions' ? tally(sites.flatMap((site) => site.country ?? [])) : [];
  const kinds = tally(sites.flatMap((site) => [...new Set(wordsOf(site.siteTypes))])).flatMap(([kind, count]) =>
    // A kind this build does not know is written in a row, and no address could ask for it.
    (SITE_TYPE_VALUES as readonly string[]).includes(kind) ? [{ kind: kind as SiteType, count }] : [],
  );
  const kindWord = asked.kind === null ? null : formatPlaceToken('siteTypes', asked.kind);

  // Narrowed to a kind, it is told to a search engine as a copy of the whole list.
  const right = kindWord === null ? listAddress(path, asked) : path;
  const left = inOrder.length - start - shown.length;
  const told = words.confirmed(sites.length, sites.filter(isConfirmed).length);
  const summary = words.summary(
    words.diveSites(sites.length),
    from === 'countries' ? `in ${name}` : countries.length === 0 ? `in the region ${name}` : `in the region ${name}: ${listOf(countries.slice(0, 5).map(([code]) => landOf(code)))}`,
  );
  return {
    ...page(
      right,
      [SITES, { text: text[from], path: `/${from}` }],
      name,
      joined([joined([name, kindWord === null ? null : lower(kindWord)], ', ') + `: ${words.diveSites(ofKind.length)}`, asked.page === 1 ? null : words.page(asked.page)], ', '),
      summary,
    ),
    repeats: kindWord !== null,
    switch: switchOf(path, sites.length, centres, 'sites'),
    figures: told,
    countries: countries.map(([code, count]) => ({ name: landOf(code), path: countryPath(code), count: words.count(count) })),
    kinds:
      kinds.length < 2 && kindWord === null
        ? []
        : [
            { word: words.all, count: words.count(sites.length), path, chosen: asked.kind === null },
            ...kinds.map(({ kind, count }) => ({
              word: formatPlaceToken('siteTypes', kind),
              count: words.count(count),
              path: listAddress(path, { page: 1, kind }),
              chosen: asked.kind === kind,
            })),
          ],
    groups,
    map: placesMapData(ofKind, (site) => lineOf(site), (site) => (isConfirmed(site) ? 1 : 0)),
    mapKey: listAddress(path, { page: 1, kind: asked.kind }),
    before: asked.page === 1 ? null : listAddress(path, { ...asked, page: asked.page - 1 }),
    next: left <= 0 ? null : { path: listAddress(path, { ...asked, page: asked.page + 1 }), text: words.next(Math.min(left, HUNDRED), inOrder.length) },
  };
}
