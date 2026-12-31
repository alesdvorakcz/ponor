import { listMark } from '@app/domain/sitePage';
import { wordsOf } from '@app/domain/words';
import { countryName } from '@app/format/display';

import { countryPath, regionPath, sitePath } from './address';
import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { calledOf } from './countryCalled';
import type { AreaRow, PlacesFile } from './placesFile';
import { depthWords, kindWords, markWords, named } from './placeWords';

/** Makes `/places.json`. With `/centres.json` it is the most the Worker does for one answer, thousands of places at once. */
export function placesFileOf(index: CatalogueIndex, sites: readonly ListedSite[]): PlacesFile {
  const kinds: Record<string, string> = {};
  const regions = new Map(index.regions.map(({ id }, at) => [id, at]));
  const countries = new Map(index.countries.map(({ code }, at) => [code, at]));
  return {
    regions: index.regions.map(({ name, sites: count }) => [name, regionPath(name), count]),
    countries: index.countries.map(({ code, sites: count }) => {
      const row: AreaRow = [countryName(code) ?? code, countryPath(code), count];
      const others = calledOf(code);
      return others.length === 0 ? row : [row[0], row[1], row[2], others];
    }),
    sites: sites.map((site) => {
      const its = wordsOf(site.siteTypes);
      for (const kind of its) kinds[kind] ??= kindWords(kind);
      return [
        sitePath(site), named(site.name), site.altNames.length === 0 ? 0 : site.altNames, site.latitude, site.longitude, site.research === 'verified' ? 1 : 0,
        its, depthWords(site.minDepthM, site.maxDepthM) ?? 0, regions.get(site.regionId ?? '') ?? -1, countries.get(site.country ?? '') ?? -1, markWords(listMark(site)) ?? 0,
      ];
    }),
    kinds,
  };
}
