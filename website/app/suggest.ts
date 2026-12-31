import { foldForMatching } from '@app/domain/search';

import { joined, SEPARATOR } from './joined';
import { areasNamed, foldedSites, type Named, sitesNamed } from './matching';
import { type AreaRow, lineOfRow, type PlaceRow, type PlacesFile } from './placesFile';
import type { PlaceLine } from './placeWords';
import { text } from './text';

/** As many as a phone shows over its keyboard. */
const MOST_AREAS = 2;
const MOST_SITES = 5;
/** One letter is in every name. */
const FEWEST_LETTERS = 2;

/** The names a visitor's typing is held against, folded once for a file. */
const folded = new WeakMap<PlacesFile, Named<PlaceRow>[]>();
function sitesOf(file: PlacesFile): Named<PlaceRow>[] {
  const known = folded.get(file) ?? foldedSites(file.sites, ([, name]) => name, ([, , others]) => others || []);
  folded.set(file, known);
  return known;
}

/**
 * **What the search field offers while somebody types** (#181): the first of what the results page would
 * have, found by its rule and said in its words (`suggest.test.ts` holds it to that).
 */
export function suggest(file: PlacesFile, typed: string): { areas: PlaceLine[]; sites: PlaceLine[] } {
  if (foldForMatching(typed).length < FEWEST_LETTERS) return { areas: [], sites: [] };

  const called = (other: string | null) => other && text.searchPage.alsoCalled(other);
  const areas = (rows: readonly AreaRow[], what: string): PlaceLine[] =>
    areasNamed(rows, ([name]) => name, ([, , , others = []]) => others, typed).flatMap(({ one: [name, path, sites], other }) =>
      path === null ? [] : [{ path, name, about: joined([called(other), what, text.lists.sites(sites)], SEPARATOR), depth: null, end: null }],
    );
  return {
    areas: [...areas(file.regions, text.searchPage.region), ...areas(file.countries, text.searchPage.country)].slice(0, MOST_AREAS),
    sites: sitesNamed(sitesOf(file), typed)
      .slice(0, MOST_SITES)
      .map(({ one, other }) => {
        const line = lineOfRow(file, one);
        return other === null ? line : { ...line, about: joined([called(other), line.about], SEPARATOR) };
      }),
  };
}
