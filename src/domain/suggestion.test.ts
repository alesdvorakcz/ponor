import { markSuggestionSent, suggestionFields, takeSuggestionSent } from './suggestion';
import type { DiveCenter, DiveSite } from './types';

const site = {
  id: 's1',
  name: 'Blue Hole',
  country: 'HR',
  latitude: 43.06,
  longitude: 16.18,
  salinity: 'fresh',
  waterBody: 'lake',
  entry: ['shore', 'boat'],
  maxDepthM: 30,
  altitudeM: null,
  siteTypes: [],
  suitableFor: null,
  altNames: ['Modrá díra'],
  description: 'A deep sinkhole.',
  wreckName: null,
  wreckSunkYear: null,
} as unknown as DiveSite;

const centre = {
  id: 'c1',
  name: 'Dive Shop',
  country: 'HR',
  latitude: 43.06,
  longitude: 16.18,
  website: null,
  address: 'Harbour 1',
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  description: null,
} as unknown as DiveCenter;

describe('suggestionFields', () => {
  it('sends only what changed, under wire names, and never a cleared position', () => {
    expect(suggestionFields('site', site, { name: 'Blue Hole', description: 'A deep sinkhole.', entry: ['boat', 'shore'] })).toEqual({});
    expect(
      suggestionFields('site', site, {
        name: 'Blue Hole 2',
        waterBody: 'quarry',
        maxDepthM: 41,
        altitudeM: 120,
        siteTypes: ['wreck'],
        wreckName: 'Maria',
        wreckSunkYear: 1944,
        altNames: ['Modrá díra', 'Blue Eye'],
        description: null,
      }),
    ).toEqual({
      name: 'Blue Hole 2',
      water_body: 'quarry',
      max_depth_m: 41,
      altitude_m: 120,
      site_types: ['wreck'],
      wreck_name: 'Maria',
      wreck_sunk_year: 1944,
      alt_names: ['Modrá díra', 'Blue Eye'],
      description: null,
    });
    // Moved: both halves go. Cleared: neither.
    expect(suggestionFields('site', site, { latitude: 44, longitude: 16.18 })).toEqual({ latitude: 44, longitude: 16.18 });
    expect(suggestionFields('site', site, { latitude: null, longitude: null })).toEqual({});
    // A name is never cleared.
    expect(suggestionFields('site', site, { name: null })).toEqual({});
  });

  it('knows a centre by its own wire names', () => {
    expect(suggestionFields('center', centre, { openingHours: 'Daily 9-17', phone: '+385 1', services: ['air'], address: 'Harbour 1' })).toEqual({
      opening_hours: 'Daily 9-17',
      phone: '+385 1',
      services: ['air'],
    });
    // A site's field is not a centre's.
    expect(suggestionFields('center', centre, { waterBody: 'lake' })).toEqual({});
  });

  it('reads text by what it says, not by stray spaces', () => {
    expect(suggestionFields('site', site, { description: 'A deep sinkhole. ' })).toEqual({});
  });
});

describe('the sent flag', () => {
  it('is taken once, for the place it was marked for', () => {
    expect(takeSuggestionSent('s1')).toBe(false);
    markSuggestionSent('s1');
    expect(takeSuggestionSent('s1')).toBe(true);
    expect(takeSuggestionSent('s1')).toBe(false);
  });

  it('is cleared by any take, so it never waits for a later visit to another place', () => {
    markSuggestionSent('s1');
    expect(takeSuggestionSent('other')).toBe(false);
    expect(takeSuggestionSent('s1')).toBe(false);
  });
});
