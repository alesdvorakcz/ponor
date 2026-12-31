/**
 * **`/centres.json`, as the browser reads it** (#181): every dive centre in a few words, for the map page once
 * somebody turns them on. A file of its own, since most visitors never ask for it. Each word in it is ready to
 * be shown (`centresFileMade.ts`), as in the file of all sites.
 */
import { joined, orNull, SEPARATOR } from './joined';
import type { ListMark } from './map/placesMapData';

export type CentreRow = [path: string, name: string, latitude: number | null, longitude: number | null, offers: string | 0, country: number];

export interface CentresFile {
  countries: string[];
  /** By name. A country is told by where it stands above, −1 for none. */
  centres: CentreRow[];
}

export function centresFile(value: unknown): CentresFile {
  const file = value as Partial<CentresFile> | null;
  if (typeof file !== 'object' || file === null || !Array.isArray(file.countries) || !Array.isArray(file.centres)) throw new Error('/centres.json is not the file of dive centres');
  return file as CentresFile;
}

export const marksOfCentres = ({ countries, centres }: CentresFile): ListMark[] =>
  centres.flatMap(([path, name, latitude, longitude, offers, country]): ListMark[] =>
    latitude === null || longitude === null
      ? []
      : [[longitude, latitude, 2, { path, name, about: orNull(joined([offers || null, countries[country] ?? null], SEPARATOR)), depth: null, end: null }]],
  );
