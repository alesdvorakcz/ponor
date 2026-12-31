import { listMark } from '@app/domain/sitePage';
import { wordsOf } from '@app/domain/words';
import { countryName, formatMarkWord, formatPlaceToken } from '@app/format/display';

import { countryPath, regionPath, sitePath } from './address';
import type { CatalogueIndex, ListedSite } from './catalogueLists';
import { calledOf } from './countryCalled';
import type { AreaRow, PlacesFile } from './placesFile';
import { depthOf, depthText, named } from './placeWords';

/**
 * What has been put in words already, kept from one answer to the next. The words cost more than all the
 * rest of the file, and thousands of sites share a few hundred of them.
 */
const depths = new Map<string, string | 0>();
const marks = new Map<string, string>();

function depth(least: number | null, greatest: number | null): string | 0 {
  const key = `${least} ${greatest}`;
  const said = depths.get(key) ?? depthText(depthOf(least, greatest)) ?? 0;
  depths.set(key, said);
  return said;
}

function markWord(site: ListedSite): string | 0 {
  const mark = listMark(site);
  if (mark === null) return 0;
  const said = marks.get(mark) ?? formatMarkWord(mark);
  marks.set(mark, said);
  return said;
}

/** Makes `/places.json`. It is the most the Worker ever does for one answer, thousands of sites at once. */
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
      for (const kind of its) kinds[kind] ??= formatPlaceToken('siteTypes', kind);
      return [
        sitePath(site), named(site.name), site.altNames.length === 0 ? 0 : site.altNames, site.latitude, site.longitude, site.research === 'verified' ? 1 : 0,
        its, depth(site.minDepthM, site.maxDepthM), regions.get(site.regionId ?? '') ?? -1, countries.get(site.country ?? '') ?? -1, markWord(site),
      ];
    }),
    kinds,
  };
}
