import { altNamesIn, foldForMatching } from '@app/domain/search';

import { joined, SEPARATOR } from './joined';
import { type AreaRow, lineOfRow, type PlaceRow, type PlacesFile } from './placesFile';
import type { PlaceLine } from './placeWords';
import { text } from './text';

/** As many as a phone shows over its keyboard. */
const MOST_AREAS = 2;
const MOST_SITES = 5;
/** One letter is in every name. */
const FEWEST_LETTERS = 2;

interface Found {
  row: PlaceRow;
  name: string;
  /** The other name it was found by. */
  other: string | null;
}

/** The names a visitor's typing is held against, folded once for a file. */
const folded = new WeakMap<PlacesFile, { row: PlaceRow; name: string; others: string[] }[]>();
function foldedSites(file: PlacesFile) {
  const known = folded.get(file) ?? file.sites.map((row) => ({ row, name: foldForMatching(row[1]), others: altNamesIn(row[2] || []) }));
  folded.set(file, known);
  return known;
}

/** Those whose name begins with the text before those that hold it further on, each in the order they came in. */
function beginningFirst<T>(all: readonly T[], nameOf: (one: T) => string, needle: string): T[] {
  return [...all.filter((one) => nameOf(one).startsWith(needle)), ...all.filter((one) => !nameOf(one).startsWith(needle))];
}

/**
 * **What the search field offers while somebody types** (#181): the first of what the results page would
 * have, found by its rule and said in its words (`suggest.test.ts` holds it to that).
 */
export function suggest(file: PlacesFile, typed: string): { areas: PlaceLine[]; sites: PlaceLine[] } {
  const needle = foldForMatching(typed);
  if (needle.length < FEWEST_LETTERS) return { areas: [], sites: [] };

  const areas = (rows: readonly AreaRow[], what: string): PlaceLine[] =>
    beginningFirst(rows.filter(([name]) => foldForMatching(name).includes(needle)), ([name]) => foldForMatching(name), needle).flatMap(([name, path, sites]) =>
      path === null ? [] : [{ path, name, about: joined([what, text.lists.sites(sites)], SEPARATOR), depth: null, end: null }],
    );

  const found = foldedSites(file).flatMap(({ row, name, others }): Found[] => {
    if (name.includes(needle)) return [{ row, name, other: null }];
    const other = others.find((one) => foldForMatching(one).includes(needle));
    return other === undefined ? [] : [{ row, name, other }];
  });
  return {
    areas: [...areas(file.regions, text.searchPage.region), ...areas(file.countries, text.searchPage.country)].slice(0, MOST_AREAS),
    sites: beginningFirst(found, ({ name }) => name, needle)
      .slice(0, MOST_SITES)
      .map(({ row, other }) => {
        const line = lineOfRow(file, row);
        return other === null ? line : { ...line, about: joined([text.searchPage.alsoCalled(other), line.about], SEPARATOR) };
      }),
  };
}
