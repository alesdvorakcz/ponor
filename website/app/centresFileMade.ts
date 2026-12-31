import { countryName } from '@app/format/display';

import { centrePath } from './address';
import type { CatalogueIndex, ListedCentre } from './catalogueLists';
import type { CentresFile } from './centresFile';
import { centreNamed, servicesOf } from './centreWords';

/** Makes `/centres.json`. */
export function centresFileOf(index: CatalogueIndex, centres: readonly ListedCentre[]): CentresFile {
  const countries = new Map(index.centres.map(({ code }, at) => [code, at]));
  return {
    countries: index.centres.map(({ code }) => countryName(code) ?? code),
    centres: centres.map((centre) => [centrePath(centre), centreNamed(centre.name), centre.latitude, centre.longitude, servicesOf(centre) ?? 0, countries.get(centre.country ?? '') ?? -1]),
  };
}
