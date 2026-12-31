import { placesFile, type PlacesFile } from './placesFile';

let asked: Promise<PlacesFile> | null = null;

/** Every site, asked for once in a visit, and again after it did not come. */
export function loadPlaces(): Promise<PlacesFile> {
  asked ??= fetch('/places.json')
    .then(async (answer) => {
      if (!answer.ok) throw new Error(`/places.json answered ${answer.status}`);
      return placesFile(await answer.json());
    })
    .catch((error: unknown) => {
      asked = null;
      throw error;
    });
  return asked;
}
