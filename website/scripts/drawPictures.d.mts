import type { PlacesFile } from '../app/placesFile';

export interface PicturedPlace {
  /** The end of the site's id, which its picture is called by. */
  end: string;
  name: string;
  depth: string | null;
  kind: string | null;
  where: string | null;
  country: string | null;
  latitude: number;
  longitude: number;
}
export function placesIn(file: PlacesFile): PicturedPlace[];
export function fileOf(place: PicturedPlace): Promise<Buffer | null>;
export function drawPictures(what: { file: PlacesFile; into: string; some?: boolean }): Promise<number>;
