// Which country a point is in, offline, for the catalogue import (#76 step 3).
//
// The app's own places get their country from the phone's reverse geocoder (src/platform/geocode.ts
// owns the shape: ISO 3166-1 alpha-2, upper case). The import has 8,000 points and no phone, so it
// asks country-coder, whose borders ship with the package and reach into each country's waters: a
// dive site lies off the coast, outside any land border. Its `territory` level gives a territory its
// own code (Puerto Rico PR, Bonaire BQ, Réunion RE), which is what iOS's `isoCountryCode` gives a
// place a diver adds there. A point in open water belongs to no country, and stays without one, as a
// phone's place does when the geocoder has no answer.
import { callingCodes, iso1A2Code } from '@rapideditor/country-coder';

/** @returns {string | null} */
export const countryAt = (latitude, longitude) => iso1A2Code([longitude, latitude], { level: 'territory' }) ?? null;

/**
 * The calling code of a country, without its plus: what a phone number printed for people at home leaves out
 * (#235). The package lists those of a country's territories as well, the country's own first, except for
 * France. A code with an area in it (`1 809`) is the part before that. @returns {string | null}
 */
export const callingCodeOf = (country) => {
  if (country === null) return null;
  if (!codes.has(country)) codes.set(country, country === 'FR' ? '33' : (callingCodes(country)[0]?.split(' ')[0] ?? null));
  return codes.get(country);
};
// Asked for every number of a page.
const codes = new Map();
