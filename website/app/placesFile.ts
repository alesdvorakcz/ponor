/**
 * **`/places.json`, as the browser reads it** (#181): every site in a few words, for the map page and for
 * what the search field offers. Each word in it is ready to be shown (`placesFileMade.ts` makes it), so
 * nothing of the app's comes along.
 */
import { joined, listed, orNull, SEPARATOR } from './joined';
import type { PlaceLine } from './placeWords';

/** A region or a country: its name, its address unless the name leaves none, how many sites it has, and what else people call it. */
export type AreaRow = [name: string, path: string | null, sites: number, others?: readonly string[]];

export type PlaceRow = [
  path: string, name: string, others: string[] | 0, latitude: number | null, longitude: number | null, confirmed: 0 | 1,
  kinds: string[], depth: string | 0, region: number, country: number, mark: string | 0,
];

export interface PlacesFile {
  regions: AreaRow[];
  countries: AreaRow[];
  /** The word for each kind there is. */
  kinds: Record<string, string>;
  /** By name. A region and a country are told by where they stand above, −1 for none. */
  sites: PlaceRow[];
}

export function placesFile(value: unknown): PlacesFile {
  const file = value as Partial<PlacesFile> | null;
  if (typeof file !== 'object' || file === null || ![file.regions, file.countries, file.sites].every(Array.isArray) || typeof file.kinds !== 'object') {
    throw new Error('/places.json is not the file of places');
  }
  return file as PlacesFile;
}

/** Where a site is: *Red Sea, Egypt*. */
export const whereOfRow = ({ regions, countries }: PlacesFile, [, , , , , , , , region, country]: PlaceRow): string | null =>
  orNull(joined([regions[region]?.[0] ?? null, countries[country]?.[0] ?? null], ', '));

export function lineOfRow(file: PlacesFile, row: PlaceRow): PlaceLine {
  const [path, name, , , , , kinds, depth, , , mark] = row;
  return {
    path,
    name,
    about: orNull(joined([listed(kinds.map((kind) => file.kinds[kind] ?? kind)), whereOfRow(file, row), mark || null], SEPARATOR)),
    depth: depth || null,
    end: null,
  };
}
