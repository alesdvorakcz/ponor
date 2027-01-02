/**
 * **What the front page says** (#181, board b181 strips 4, 8 and 9, the owner's picks 3 C, 4 B, 8 A and
 * 9 A): how much there is, the search, the world with every site on it, three places worth a look, and the
 * largest regions and countries.
 */
import { foldForMatching } from '@app/domain/search';
import { countryName } from '@app/format/display';

import { countryPath, regionPath } from './address';
import type { CatalogueIndex, ListedSite, NamedPlaces } from './catalogueLists';
import type { ListLink } from './listPage';
import { text } from './text';
import { marksOf, type WorldMarks } from './world/marks';
import { type LookKind, lookView } from './worthALookView';

/** As many as a laptop shows of each. A phone shows half of them (the style sheet). */
const LARGEST = 12;

export interface HomeView {
  heading: string;
  about: string;
  world: WorldMarks | null;
  /** The list alone, and the day beside it: a page opened before a deploy reads the new answer by the old rules. */
  look: LookKind[] | null;
  day: number;
  regions: ListLink[];
  countries: ListLink[];
  allRegions: string;
  allCountries: string;
}

interface Area {
  name: string;
  path: string | null;
  sites: number;
}

/** The most sites first, and those with as many by name. */
const largest = (areas: readonly Area[]): ListLink[] =>
  areas
    .map((area) => ({ ...area, folded: foldForMatching(area.name) }))
    .sort((a, b) => b.sites - a.sites || (a.folded < b.folded ? -1 : a.folded > b.folded ? 1 : 0))
    .slice(0, LARGEST)
    .map(({ name, path, sites }) => ({ name, path, count: text.lists.count(sites) }));

/** `day` counts days, for the places of that day, and `now` is what the server says of them. */
export function homeView(index: CatalogueIndex, sites: readonly ListedSite[], day: number, now?: NamedPlaces): HomeView {
  const words = text.front;
  return {
    heading: words.heading(index.sites, index.countries.length),
    about: words.about(index.confirmed),
    world: marksOf(sites),
    look: lookView(sites, index.regions, day, now),
    day,
    regions: largest(index.regions.map((region) => ({ name: region.name, path: regionPath(region.name), sites: region.sites }))),
    countries: largest(index.countries.map(({ code, sites: its }) => ({ name: countryName(code) ?? code, path: countryPath(code), sites: its }))),
    allRegions: words.allRegions(index.regions.length),
    allCountries: words.allCountries(index.countries.length),
  };
}
