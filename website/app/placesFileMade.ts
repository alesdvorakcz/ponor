import { listMark } from '@app/domain/sitePage';
import { wordsOf } from '@app/domain/words';
import { countryName, formatMarkWord, formatPlaceToken } from '@app/format/display';

import { countryPath, regionPath, sitePath } from './address';
import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { calledOf } from './countryCalled';
import type { AreaRow, PlacesFile } from './placesFile';
import { depthOf, depthText, named } from './placeWords';

/**
 * Makes `/places.json`. It is the most the Worker ever does for one answer, thousands of sites at once,
 * so a depth range that several have is put in words once.
 */
export function placesFileOf(index: CatalogueIndex, sites: readonly ListedSite[]): PlacesFile {
  const kinds: Record<string, string> = {};
  const regions = new Map(index.regions.map(({ id }, at) => [id, at]));
  const countries = new Map(index.countries.map(({ code }, at) => [code, at]));
  const depths = new Map<string, string | 0>();
  const depth = (least: number | null, greatest: number | null): string | 0 => {
    const key = `${least} ${greatest}`;
    const said = depths.get(key) ?? depthText(depthOf(least, greatest)) ?? 0;
    depths.set(key, said);
    return said;
  };
  return {
    regions: index.regions.map(({ name, sites: count }) => [name, regionPath(name), count]),
    countries: index.countries.map(({ code, sites: count }) => {
      const row: AreaRow = [countryName(code) ?? code, countryPath(code), count];
      const others = calledOf(code);
      return others.length === 0 ? row : [row[0], row[1], row[2], others];
    }),
    sites: sites.map((site) => {
      const its = wordsOf(site.siteTypes);
      for (const kind of its) kinds[kind] ??= formatPlaceToken('siteTypes', kind);
      const mark = listMark(site);
      return [
        sitePath(site), named(site.name), site.altNames.length === 0 ? 0 : site.altNames, site.latitude, site.longitude, site.research === 'verified' ? 1 : 0,
        its, depth(site.minDepthM, site.maxDepthM), regions.get(site.regionId ?? '') ?? -1, countries.get(site.country ?? '') ?? -1, mark === null ? 0 : formatMarkWord(mark),
      ];
    }),
    kinds,
  };
}
