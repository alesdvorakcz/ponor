import { describe, expect, it } from 'vitest';

import { functions } from '../test/fakePlaces';
import { readFound, readIndex, readPlaces } from './catalogueLists';
import { placesFileOf } from './placesFileMade';
import { foundIn, searchView } from './searchPage';
import { suggest } from './suggest';

const index = readIndex(functions.website_index!({}));
const everything = readPlaces(functions.website_places!({}));
const file = placesFileOf(index, everything);
const namesOf = (typed: string) => {
  const { areas, sites } = suggest(file, typed);
  return [areas.map(({ name }) => name), sites.map(({ name }) => name)];
};

describe('what the search field offers (#181)', () => {
  it('has regions and countries first, then sites, each with where it is', () => {
    expect(suggest(file, 'red')).toEqual({
      areas: [
        { path: '/region/red-cove', name: 'Red Cove', about: 'Region · 1 site', depth: null, end: null },
        { path: '/region/red-cove', name: 'Red-Cove', about: 'Region · 1 site', depth: null, end: null },
      ],
      sites: [{ path: '/site/red-wall-bb0000000001', name: 'Red Wall', about: 'Wall · Red Cove, Egypt', depth: 'to 40 m', end: null }],
    });
    expect(suggest(file, 'czech').areas).toEqual([{ path: '/country/czechia', name: 'Czechia', about: 'Country · 5 sites', depth: null, end: null }]);
  });

  it('minds neither capitals nor accents, and knows a site by another of its names', () => {
    expect(namesOf('SKOLA')).toEqual([['Škola Lakes'], ['Lom Škola']]);
    expect(namesOf('  Åland ')).toEqual(namesOf('aland'));
    expect(suggest(file, 'quarry').sites).toMatchObject([{ name: 'Zátopek', about: 'Also called The Quarry · Škola Lakes, Czechia' }]);
  });

  it('has the names that begin with the text before those that hold it, and no more than fit', () => {
    expect(namesOf('line')[1]).toEqual(['East of the Line', 'West of the Line']);
    expect(namesOf('w')).toEqual([[], []]);
    expect(namesOf('we')[1]?.[0]).toBe('West of the Line');
    expect(namesOf('kelp stone')[1]).toEqual(['Kelp Stone 001', 'Kelp Stone 002', 'Kelp Stone 003', 'Kelp Stone 004', 'Kelp Stone 005']);
  });

  it.each(['', ' ', 'k', ' k ', '\u0301\u0301'])('waits for two letters: %j', (typed) => {
    expect(namesOf(typed)).toEqual([[], []]);
  });

  it('knows a country by what people call it', () => {
    expect(suggest(file, 'turkey').areas).toEqual([{ path: '/country/turkiye', name: 'Türkiye', about: 'Also called Turkey · Country · 1 site', depth: null, end: null }]);
    expect(suggest(file, 'saint luc').areas).toMatchObject([{ name: 'St. Lucia' }]);
  });

  it.each(['red', 'coral', 'kelp stone 0', 'line', 'stone', 'pond', 'škola', 'fiji', 'an', '100%', 'garden', 'the quarry', 'turkey', 'saint'])('offers nothing that is not on the page of %s', (typed) => {
    const page = searchView(typed, index, foundIn(typed, readFound(functions.website_search!({ p_text: typed })), () => ({ sites: everything, centres: [] })), []);
    const { areas, sites } = suggest(file, typed);
    expect(page.areas).toEqual(expect.arrayContaining(areas));
    expect(page.sites).toEqual(expect.arrayContaining(sites));
    // In the page's own order, too.
    expect(page.sites.slice(0, sites.length)).toEqual(sites);
  });
});
