import { SITE_TYPE_VALUES, type SiteType } from '@app/domain/types';

import { countryPath, slugOf } from './address';
import type { CatalogueIndex } from './catalogueLists';

/** Which hundred of a list is asked for, and of what kind the sites are to be. */
export interface AskedOfList {
  page: number;
  kind: SiteType | null;
}

/** The one right address of a part of a list. The first page is the list itself. */
export function listAddress(path: string, { page, kind }: AskedOfList): string {
  const query = [...(kind === null ? [] : [`kind=${kind}`]), ...(page === 1 ? [] : [`page=${page}`])].join('&');
  return query === '' ? path : `${path}?${query}`;
}

const isKind = (value: string): value is SiteType => (SITE_TYPE_VALUES as readonly string[]).includes(value);

/** What an address asks of a list; null for something no list has, which is a page nobody has. */
export function readAsked(search: URLSearchParams): AskedOfList | null {
  const [page, kind] = [search.get('page') ?? '1', search.get('kind')];
  if (!/^[1-9]\d{0,5}$/.test(page) || (kind !== null && !isKind(kind))) return null;
  return { page: Number(page), kind };
}

/** Where somebody at another spelling of this address is led; null at the right one, whatever else it carries. */
export function leadsTo(url: URL, path: string, asked: AskedOfList): string | null {
  return url.pathname === path && url.searchParams.get('page') !== '1' ? null : listAddress(path, asked);
}

/**
 * Every region an address stands for. The database does not keep their names apart, so two could come to
 * share one: their sites are then on one page, and none is lost.
 */
export function regionsAt(param: string, regions: CatalogueIndex['regions']): CatalogueIndex['regions'] {
  const slug = slugOf(param);
  return slug === '' ? [] : regions.filter((region) => slugOf(region.name) === slug);
}

/** The code of the country an address stands for, among those that have a site. */
export function countryAt(param: string, countries: CatalogueIndex['countries']): string | null {
  const path = `/country/${slugOf(param)}`;
  return countries.find(({ code }) => countryPath(code) === path)?.code ?? null;
}
