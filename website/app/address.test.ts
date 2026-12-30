import { describe, expect, it } from 'vitest';

import { countryPath, regionPath, endFromParam, placeEnd, sitePath, slugOf } from './address';
import { ORIGIN } from './origin';

const END = '0199aa00bbcc';
const LONG = 'Reef '.repeat(40);
const NAMES: [string | null, string][] = [
  ['SS Thistlegorm', 'ss-thistlegorm'],
  ['Škola & Lom č. 2', 'skola-lom-c-2'],
  ['Blåhøj', 'blahoj'],
  ['Straße', 'strasse'],
  ['Łódź Þórr Đakovo Œuvre Æbelø ısı', 'lodz-thorr-dakovo-oeuvre-aebelo-isi'],
  ['Shark’s Bay', 'sharks-bay'],
  ["Diver's Rock", 'divers-rock'],
  ['  -- Reef --  ', 'reef'],
  ['Голубая дыра', ''],
  ['青の洞窟', ''],
  ['🐠', ''],
  ['', ''],
  [null, ''],
];

describe('a place’s address (#181)', () => {
  it.each(NAMES)('writes %j as "%s"', (name, slug) => {
    expect(slugOf(name)).toBe(slug);
  });

  it('cuts a long name to 80 characters, and never ends in a hyphen', () => {
    expect(slugOf('a'.repeat(200))).toBe('a'.repeat(80));
    expect(slugOf(LONG)).toBe('reef-'.repeat(16).slice(0, -1));
  });

  it('is the name and the end of the id, or the end alone', () => {
    expect(sitePath({ end: END, name: 'SS Thistlegorm' })).toBe(`/site/ss-thistlegorm-${END}`);
    expect(sitePath({ end: END, name: 'Голубая дыра' })).toBe(`/site/${END}`);
    expect(sitePath({ end: END, name: null })).toBe(`/site/${END}`);
    expect(ORIGIN).toBe('https://ponor.app');
  });

  it('gives the end back, whatever stands before it', () => {
    expect(placeEnd(`0199aa00-1111-7222-8333-${END}`)).toBe(END);
    expect(endFromParam(`ss-thistlegorm-${END}`)).toBe(END);
    expect(endFromParam(`another-name-${END}`)).toBe(END);
    expect(endFromParam(END)).toBe(END);
    expect(endFromParam(`0199aa00-1111-7222-8333-${END}`)).toBe(END);
    expect(endFromParam(`SS-Thistlegorm-${END.toUpperCase()}`)).toBe(END);
    for (const name of [...NAMES.map(([one]) => one), LONG]) {
      expect(endFromParam(sitePath({ end: END, name }).slice('/site/'.length))).toBe(END);
    }
  });

  it('finds no end where there is none', () => {
    for (const param of ['', 'ss-thistlegorm', END.slice(1), `reef-${END.slice(1)}`, `reef${END}`, `${END}-`, `${END}/x`, `${END}\n`]) {
      expect(endFromParam(param)).toBeNull();
    }
  });
});

describe('the lists a site stands in (#181)', () => {
  it('are found by their name', () => {
    expect(regionPath('Red Sea')).toBe('/region/red-sea');
    expect(countryPath('eg')).toBe('/country/egypt');
  });

  it('have no address without a name an address can carry', () => {
    expect(regionPath('東京')).toBeNull();
    expect(countryPath('XX')).toBeNull();
  });
});
