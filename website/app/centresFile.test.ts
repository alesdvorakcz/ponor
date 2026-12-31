import { describe, expect, it } from 'vitest';

import type { CatalogueIndex, ListedCentre } from './catalogueLists';
import { centresFile, marksOfCentres } from './centresFile';
import { centresFileOf } from './centresFileMade';

const index: CatalogueIndex = { sites: 0, confirmed: 0, regions: [], countries: [], centres: [{ code: 'EG', centres: 2 }, { code: 'MC', centres: 1 }] };
const centre = (end: string, more: Partial<ListedCentre>): ListedCentre => ({ end, name: 'Kelp Divers', latitude: 28.5, longitude: 34.5, country: 'EG', services: [], ...more });

describe('the file of every dive centre (#181)', () => {
  const file = centresFileOf(index, [
    centre('0199aa00bbcc', { services: ['courses', 'rental'] }), centre('0199aa00bbcd', { name: null, country: 'MC' }), centre('0199aa00bbce', { country: null }), centre('0199aa00bbcf', { latitude: null, longitude: null }),
  ]);

  it('is their marks for a map, each with its words, and none for a centre nobody has placed', () => {
    const at = (path: string, name: string, about: string | null) => [34.5, 28.5, 2, { path, name, about, depth: null, end: null }];
    expect(marksOfCentres(file)).toEqual([
      at('/centre/kelp-divers-0199aa00bbcc', 'Kelp Divers', 'Courses, rental · Egypt'), at('/centre/0199aa00bbcd', 'Unnamed centre', 'Monaco'), at('/centre/kelp-divers-0199aa00bbce', 'Kelp Divers', null),
    ]);
  });

  it('is told from anything else by whoever reads it', () => {
    expect(centresFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
    for (const other of [null, 'x', [], {}, { centres: [] }, { ...file, centres: 'none' }]) expect(() => centresFile(other)).toThrow();
  });
});
