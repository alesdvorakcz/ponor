import { countryName } from '@app/format/display';

import { centrePath } from './address';
import type { CatalogueIndex, ListedCentre } from './catalogueLists';
import type { CentresFile } from './centresFile';
import { centreNamed, servicesOf } from './centreWords';

/** Makes `/centres.json`. */
export function centresFileOf(index: CatalogueIndex, centres: readonly ListedCentre[]): CentresFile {
  // The same few lists of services come again and again, and putting them in words is half of the work.
  const words = new Map<string, string | 0>();
  const offers = (centre: ListedCentre) => {
    const key = centre.services.join();
    const its = words.get(key) ?? servicesOf(centre) ?? 0;
    words.set(key, its);
    return its;
  };
  const countries = new Map(index.centres.map(({ code }, at) => [code, at]));
  return {
    countries: index.centres.map(({ code }) => countryName(code) ?? code),
    centres: centres.map((centre) => [centrePath(centre), centreNamed(centre.name), centre.latitude, centre.longitude, offers(centre), countries.get(centre.country ?? '') ?? -1]),
  };
}
