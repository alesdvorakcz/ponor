import { describe, expect, it } from 'vitest';

import { countryAt, leadsTo, listAddress, readAsked, regionsAt } from './listAddress';

const asked = (query: string) => readAsked(new URLSearchParams(query));
const region = (id: string, name: string) => ({ id, name, sites: 1 });
const country = (code: string) => ({ code, sites: 1, confirmed: 0 });

describe('the address of a list (#181)', () => {
  it('says the kind and the page only when there is something to say', () => {
    expect(listAddress('/region/red-sea', { page: 1, kind: null })).toBe('/region/red-sea');
    expect(listAddress('/region/red-sea', { page: 2, kind: null })).toBe('/region/red-sea?page=2');
    expect(listAddress('/region/red-sea', { page: 1, kind: 'wreck' })).toBe('/region/red-sea?kind=wreck');
    expect(listAddress('/region/red-sea', { page: 3, kind: 'blue_water' })).toBe('/region/red-sea?kind=blue_water&page=3');
  });

  it('is read back', () => {
    expect(asked('')).toEqual({ page: 1, kind: null });
    expect(asked('utm_source=x')).toEqual({ page: 1, kind: null });
    expect(asked('page=1')).toEqual({ page: 1, kind: null });
    expect(asked('kind=blue_water&page=3')).toEqual({ page: 3, kind: 'blue_water' });
  });

  it.each(['page=0', 'page=-1', 'page=x', 'page=', 'page=1.5', 'page=01', 'page=1e2', 'page=99999999999', 'kind=nonsense', 'kind=', 'kind=Reef'])('is nobody’s with %s', (query) => {
    expect(asked(query)).toBeNull();
  });

  it('leads to the one right address, and nowhere from there', () => {
    const at = (address: string) => {
      const url = new URL(address, 'https://ponor.app');
      return leadsTo(url, '/region/red-sea', readAsked(url.searchParams)!);
    };
    expect(at('/region/red-sea')).toBeNull();
    expect(at('/region/red-sea?utm_source=x')).toBeNull();
    expect(at('/region/red-sea?page=2&utm_source=x')).toBeNull();
    expect(at('/region/red-sea?page=2&kind=reef')).toBeNull();
    expect(at('/region/Red-Sea')).toBe('/region/red-sea');
    expect(at('/region/red-sea/?page=2')).toBe('/region/red-sea?page=2');
    expect(at('/region/red-sea?page=1')).toBe('/region/red-sea');
  });
});

describe('what a list’s address finds (#181)', () => {
  const regions = [region('1', 'Red Sea'), region('2', 'Škola Lakes'), region('3', 'Red-Sea'), region('4', 'Чёрное море')];

  it('is every region of that address, so that none is lost', () => {
    expect(regionsAt('red-sea', regions).map(({ id }) => id)).toEqual(['1', '3']);
    expect(regionsAt('Red-Sea', regions).map(({ id }) => id)).toEqual(['1', '3']);
    expect(regionsAt('skola-lakes', regions).map(({ id }) => id)).toEqual(['2']);
    expect(regionsAt('nowhere', regions)).toEqual([]);
    // A name with nothing Latin in it leaves no address, and an empty one is not its.
    expect(regionsAt('', regions)).toEqual([]);
    expect(regionsAt('-', regions)).toEqual([]);
  });

  it('is a country that has a site', () => {
    const countries = [country('EG'), country('CI'), country('QQ')];
    expect(countryAt('egypt', countries)).toBe('EG');
    expect(countryAt('Egypt', countries)).toBe('EG');
    expect(countryAt('cote-divoire', countries)).toBe('CI');
    for (const slug of ['sudan', '', '-', 'eg-']) expect(countryAt(slug, countries)).toBeNull();
  });
});
