import { fileInBrowser } from './fileInBrowser';
import { placesFile } from './placesFile';

/** Every site. */
export const loadPlaces = fileInBrowser('/places.json', placesFile);
