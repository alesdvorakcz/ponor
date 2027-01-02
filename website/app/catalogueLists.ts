import { type SitePicture, sitePicture } from '@app/domain/sitePictures';
import type { DiveCenter, DiveSite } from '@app/domain/types';

import { placeEnd } from './address';
import { CatalogueUnavailable } from './catalogue';
import { end, figure, isRow, position, type Row, text, word, words } from './read';

/** A site as a list, a map and a search show it. */
export type ListedSite = Pick<
  DiveSite,
  'name' | 'altNames' | 'latitude' | 'longitude' | 'country' | 'regionId' | 'siteTypes' | 'minDepthM' | 'maxDepthM' | 'research' | 'notice'
> & { end: string };

/** A dive centre as the lists have it. */
export type ListedCentre = Pick<DiveCenter, 'name' | 'latitude' | 'longitude' | 'country' | 'services'> & { end: string };

export interface CatalogueIndex {
  sites: number;
  confirmed: number;
  regions: { id: string; name: string; sites: number }[];
  /** Those with a site. */
  countries: { code: string; sites: number; confirmed: number }[];
  /** Those with a dive centre, with a site or without one. */
  centres: { code: string; centres: number }[];
}

const unreadable = (asked: string): never => {
  throw new CatalogueUnavailable(`${asked} answered something this website cannot read`);
};
const listIn = (value: unknown, asked: string): unknown[] => (Array.isArray(value) ? (value as unknown[]) : unreadable(asked));
const figureIn = (value: unknown, asked: string): number => figure(value) ?? unreadable(asked);

/** The short row of `website_places` and `website_search`, an array in the order file 16 writes it. */
function shortRow(row: unknown): ListedSite[] {
  if (!Array.isArray(row)) return [];
  const [ending, name, altNames, latitude, longitude, country, regionId, siteTypes, least, greatest, research, notice] = row as unknown[];
  const itsEnd = end(ending);
  if (itsEnd === null) return [];
  return [
    {
      end: itsEnd,
      name: text(name),
      altNames: words(altNames),
      ...position(latitude, longitude),
      country: text(country),
      regionId: text(regionId),
      siteTypes: words(siteTypes),
      minDepthM: figure(least),
      maxDepthM: figure(greatest),
      research: word(research),
      notice: word(notice),
    },
  ];
}

/** `website_index`: how many there are. */
export function readIndex(value: unknown): CatalogueIndex {
  const asked = 'website_index';
  if (!isRow(value)) return unreadable(asked);
  const rows = (list: unknown): Row[] => listIn(list, asked).filter(isRow);
  return {
    sites: figureIn(value.sites, asked),
    confirmed: figureIn(value.confirmed, asked),
    regions: rows(value.regions).flatMap((row) => {
      const [id, name, sites] = [text(row.id), text(row.name), figure(row.sites) ?? 0];
      return id === null || name === null || sites === 0 ? [] : [{ id, name, sites }];
    }),
    countries: rows(value.countries).flatMap((row) => {
      const [code, sites, confirmed] = [text(row.country), figure(row.sites) ?? 0, figure(row.confirmed) ?? 0];
      return code === null || sites === 0 ? [] : [{ code, sites, confirmed }];
    }),
    centres: rows(value.countries).flatMap((row) => {
      const [code, centres] = [text(row.country), figure(row.centres) ?? 0];
      return code === null || centres === 0 ? [] : [{ code, centres }];
    }),
  };
}

/** `website_places`: the sites of a region, of a country or of everywhere, by name. */
export function readPlaces(value: unknown): ListedSite[] {
  return listIn(isRow(value) ? value.sites : null, 'website_places').flatMap(shortRow);
}

/** The short row of a centre, in both answers too. What it offers came later, and an older answer is read without it. */
function shortCentre(row: unknown): ListedCentre[] {
  if (!Array.isArray(row)) return [];
  const [ending, name, latitude, longitude, country, services] = row as unknown[];
  const itsEnd = end(ending);
  return itsEnd === null ? [] : [{ end: itsEnd, name: text(name), ...position(latitude, longitude), country: text(country), services: words(services) }];
}

/** The dive centres of the same answer. */
export function readCentres(value: unknown): ListedCentre[] {
  return listIn(isRow(value) ? value.centres : null, 'website_places').flatMap(shortCentre);
}

/** What a place the front page names is now: the end it answers to, and the picture it shows (#274). */
export type NamedPlaces = ReadonlyMap<string, { end: string; picture: SitePicture | null }>;

/** `website_look`, under each end that was asked. A server from before #274 has no such function, and then nothing is known. */
export function readNamed(value: unknown): NamedPlaces {
  const named = Object.entries(isRow(value) ? value : unreadable('website_look')).flatMap(([asked, said]) => {
    const [now, pictures] = Array.isArray(said) ? (said as unknown[]) : [];
    const [its, itsNow] = [end(asked), end(now)];
    return its === null || itsNow === null ? [] : [[its, { end: itsNow, picture: sitePicture(pictures) }] as const];
  });
  return new Map(named);
}

/** `website_search` gives a hundred places at most, and says how many there are, centres among them. */
const MOST_FOUND = 100;

export function readFound(value: unknown): { sites: ListedSite[]; centres: ListedCentre[]; more: boolean } {
  const asked = 'website_search';
  if (!isRow(value)) return unreadable(asked);
  return { sites: listIn(value.sites, asked).flatMap(shortRow), centres: listIn(value.centres, asked).flatMap(shortCentre), more: figureIn(value.total, asked) > MOST_FOUND };
}

/**
 * `search_sites`, the app's own search, which finds a name with a letter wrong. It answers whole rows,
 * and to a signed-in diver their own places in review too, so what a list shows is taken by name and a
 * place that is not public is not taken at all.
 */
export function readNear(value: unknown): ListedSite[] {
  return listIn(value, 'search_sites').flatMap((row) => {
    if (!isRow(row) || row.status !== 'active' || row.deleted_at !== null) return [];
    return shortRow([
      placeEnd(text(row.id) ?? ''), row.name, row.alt_names, row.latitude, row.longitude, row.country, row.region_id, row.site_types,
      row.min_depth_m, row.max_depth_m, row.research, row.notice,
    ]);
  });
}
