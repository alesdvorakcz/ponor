import type { PlacesFile } from '../app/placesFile';

export interface PicturedPlace {
  /** The end of the site's id, which its picture is called by. */
  end: string;
  name: string;
  depth: string | null;
  /** What it is, in small letters, as the website lists it. */
  kind: string | null;
  /** *unconfirmed* or *diving prohibited*. */
  mark: string | null;
  where: string | null;
  country: string | null;
  latitude: number;
  longitude: number;
}
export function placesIn(file: PlacesFile): PicturedPlace[];
export function fileOf(place: PicturedPlace): Promise<Buffer | null>;
export function drawPictures(what: { file: PlacesFile; into: string; some?: boolean }): Promise<{ asked: number; drawn: number }>;
