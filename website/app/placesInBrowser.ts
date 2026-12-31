import { placesFile, type PlacesFile } from './placesFile';

let asked: { answer: Promise<PlacesFile>; stop: () => void } | null = null;

/** Every site, asked for once in a visit, and again after it did not come. `anew` lets go of one that hangs. */
export function loadPlaces(anew = false): Promise<PlacesFile> {
  if (anew) {
    asked?.stop();
    asked = null;
  }
  if (asked === null) {
    const hung = new AbortController();
    const answer = fetch('/places.json', { signal: hung.signal }).then(async (its) => {
      if (!its.ok) throw new Error(`/places.json answered ${its.status}`);
      return placesFile(await its.json());
    });
    const mine = { answer, stop: () => hung.abort() };
    asked = mine;
    answer.catch(() => {
      if (asked === mine) asked = null;
    });
  }
  return asked.answer;
}
