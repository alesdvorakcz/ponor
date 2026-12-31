import { describe, expect, it } from 'vitest';

import { distanceKm } from '@app/domain/geo';

import type { ListedCentre, ListedSite } from './catalogueLists';
import { centresView } from './centresPage';

const centre = (n: number, more: Partial<ListedCentre> = {}): ListedCentre => ({ end: String(n).padStart(12, '0'), name: `Divers ${n}`, latitude: 28.5, longitude: 34.5, country: 'EG', services: [], ...more });
const site = (name: string, latitude: number): ListedSite => ({
  end: '0000000000b1', name, altNames: [], latitude, longitude: 34.5, country: 'EG', regionId: null, siteTypes: [], minDepthM: null, maxDepthM: null, research: null, notice: null,
});
const of = (centres: ListedCentre[], sites: ListedSite[] = [], page = 1) => centresView({ centres, sites, page, path: '/country/egypt', name: 'Egypt' });

describe('a country’s dive centres (#181, board b181 strip 11 A)', () => {
  it('says under a name what tells it from the others: what it offers, and the nearest site', () => {
    const its = of([centre(1, { services: ['courses', 'rental'] }), centre(2)], [site('Canyon', 28.6), site('Lighthouse', 28.501)]);
    expect(its?.places.map(({ about }) => about)).toEqual(['Courses, rental · 110 m from Lighthouse', '110 m from Lighthouse']);
    expect(its?.places[0]).toMatchObject({ path: '/centre/divers-1-000000000001', depth: null, end: null });
  });

  it('finds the nearest of many as anybody would who measured them all', () => {
    const sites = Array.from({ length: 60 }, (_, at) => ({ ...site(`S${at}`, 28 + ((at * 37) % 60) / 60), longitude: 34 + ((at * 23) % 60) / 60 }));
    const centres = Array.from({ length: 20 }, (_, at) => centre(at + 1, { latitude: 28 + at / 20, longitude: 35 - at / 20 }));
    const nearest = ({ latitude, longitude }: ListedCentre) =>
      [...sites].sort((a, b) => distanceKm({ latitude: latitude!, longitude: longitude! }, a as never) - distanceKm({ latitude: latitude!, longitude: longitude! }, b as never))[0]?.name;
    expect(of(centres, sites)?.places.map(({ about }) => about?.split(' from ')[1])).toEqual(centres.map(nearest));
  });

  it('has a map of its own for each country, and the same one on every hundred of it', () => {
    const many = Array.from({ length: 103 }, (_, at) => centre(at + 1));
    const other = centresView({ centres: many, sites: [], page: 1, path: '/country/monaco', name: 'Monaco' });
    expect([of(many)?.mapKey, of(many, [], 2)?.mapKey]).toEqual(['/country/egypt/centres', '/country/egypt/centres']);
    expect(other?.mapKey).toBe('/country/monaco/centres');
  });

  it('names no site that is far away, and none for a centre nobody has placed', () => {
    expect(of([centre(1)], [site('Far Reef', 40)])?.places[0]?.about).toBeNull();
    expect(of([centre(1, { latitude: null, longitude: null })], [site('Canyon', 28.6)])?.places[0]?.about).toBeNull();
  });

  it('has a hundred on a page, every one of them on its map, and the way to the rest', () => {
    const many = Array.from({ length: 103 }, (_, at) => centre(at + 1));
    const [first, second] = [of(many), of(many, [], 2)];
    expect([first?.places.length, first?.before, first?.next?.path, first?.next?.text]).toEqual([100, null, '/country/egypt/centres?page=2', 'Next 3 of 103']);
    expect([second?.places.length, second?.before, second?.next]).toEqual([3, '/country/egypt/centres', null]);
    expect([first?.map?.marks.length, second?.map?.marks.length]).toEqual([103, 103]);
    expect(new Set(first?.map?.marks.map(([, , of]) => of))).toEqual(new Set([2]));
    expect([first?.address, second?.address]).toEqual(['https://ponor.app/country/egypt/centres', 'https://ponor.app/country/egypt/centres?page=2']);
    expect(of(many, [], 3)).toBeNull();
  });

  it('leads to the country’s sites, and does not where there are none', () => {
    const [some, none] = [of([centre(1)], [site('Canyon', 28.6)]), of([centre(1)])];
    expect(some?.switch).toEqual({ sites: { count: '1', path: '/country/egypt' }, centres: { count: '1', path: '/country/egypt/centres' }, shown: 'centres' });
    expect(none?.switch).toBeNull();
    expect(some?.title).toBe('Egypt: 1 dive centre · Ponor');
  });
});
