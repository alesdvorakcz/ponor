import { foldedRegionNames, regionChoices, regionCounts, regionNames } from './regions';
import type { DiveRegion } from './types';

/**
 * **The Sites directory's *Region* filter, as rules** (#93, strip 8): how many of the phone's places
 * each region holds, which regions the Regions page offers and in what order, and the names search
 * reads. Region names are English as stored (§10), so the order is the folded English name's.
 */

const region = (id: string, name: string | null): DiveRegion => ({
  id,
  name,
  countries: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
});

describe('regionCounts', () => {
  it('counts the places in each region and leaves places in none uncounted', () => {
    const counts = regionCounts([
      { regionId: 'r-red' },
      { regionId: 'r-bali' },
      { regionId: 'r-red' },
      { regionId: null },
    ]);
    expect([...counts.entries()].sort()).toEqual([
      ['r-bali', 1],
      ['r-red', 2],
    ]);
  });

  it('skips a row it cannot read rather than failing the page', () => {
    const rows = [null, { regionId: 7 }, { regionId: '' }, { regionId: 'r-red' }] as unknown as { regionId: string | null }[];
    expect([...regionCounts(rows).entries()]).toEqual([['r-red', 1]]);
  });
});

describe('regionChoices', () => {
  const regions = [
    region('r-red', 'Red Sea'),
    region('r-bali', 'Bali'),
    region('r-empty', 'Azores'),
    region('r-eu', 'Central European Lakes and Quarries'),
    region('r-nameless', null),
  ];
  const counts = new Map([
    ['r-red', 318],
    ['r-bali', 41],
    ['r-eu', 12],
    ['r-nameless', 3],
    ['r-gone', 5],
  ]);

  it('offers every named region holding a place, alphabetically, with its count', () => {
    expect(regionChoices(regions, counts)).toEqual([
      { id: 'r-bali', name: 'Bali', count: 41 },
      { id: 'r-eu', name: 'Central European Lakes and Quarries', count: 12 },
      { id: 'r-red', name: 'Red Sea', count: 318 },
    ]);
  });

  it('offers none with nothing in it, nor a count for a region the list does not hold', () => {
    const ids = regionChoices(regions, counts).map((choice) => choice.id);
    expect(ids).not.toContain('r-empty');
    expect(ids).not.toContain('r-gone');
  });

  it('orders by the folded name, so an accent does not send a region to the end', () => {
    const accented = [region('r-z', 'Zanzibar'), region('r-e', 'Éire'), region('r-a', 'Azores')];
    const all = new Map([
      ['r-z', 1],
      ['r-e', 1],
      ['r-a', 1],
    ]);
    expect(regionChoices(accented, all).map((choice) => choice.name)).toEqual(['Azores', 'Éire', 'Zanzibar']);
  });
});

describe('regionNames', () => {
  it('names each named region by its id, trimmed, and leaves a nameless one out', () => {
    const names = regionNames([region('r-red', ' Red Sea '), region('r-blank', '  '), region('r-null', null)]);
    expect([...names.entries()]).toEqual([['r-red', 'Red Sea']]);
  });
});

describe('foldedRegionNames', () => {
  it('folds each named region’s name once, for search', () => {
    const folded = foldedRegionNames([region('r-eire', ' Éire '), region('r-red', 'Red Sea'), region('r-null', null)]);
    expect([...folded.entries()]).toEqual([
      ['r-eire', 'eire'],
      ['r-red', 'red sea'],
    ]);
  });
});
