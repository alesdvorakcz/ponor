import { parseSiteDetails, type SiteDetails } from '@app/domain/siteDetails';
import type { Agency, DiveCenter, DiveSite, Service } from '@app/domain/types';

import { CatalogueUnavailable } from './catalogue';
import { end, figure, isRow, position, type Row, text, word, words } from './read';

/** A site as everybody may read it. The app's own type, without who made it and how it was approved. */
export type PublicSite = Pick<
  DiveSite,
  | 'id' | 'name' | 'country' | 'latitude' | 'longitude' | 'salinity' | 'waterBody' | 'entry' | 'minDepthM' | 'maxDepthM'
  | 'altitudeM' | 'siteTypes' | 'suitableFor' | 'altNames' | 'description' | 'wreckName' | 'wreckSunkYear' | 'research'
  | 'notice' | 'source' | 'pictures'
> & { updatedAt: string | null };

/** A site near another one, as far as a list and a map show it. */
export type NearPlace = Pick<
  DiveSite,
  'name' | 'siteTypes' | 'minDepthM' | 'maxDepthM' | 'research' | 'notice' | 'latitude' | 'longitude'
> & { end: string; distanceKm: number | null };

export type SiteAnswer =
  | {
      kind: 'site';
      site: PublicSite;
      region: { id: string; name: string } | null;
      details: SiteDetails | null;
      near: NearPlace[];
      centres: CentresOfSite;
    }
  | Fate;

function publicSite(row: Row, id: string): PublicSite {
  return {
    id,
    name: text(row.name),
    country: text(row.country),
    ...position(row.latitude, row.longitude),
    salinity: word(row.salinity),
    waterBody: word(row.water_body),
    entry: words(row.entry),
    minDepthM: figure(row.min_depth_m),
    maxDepthM: figure(row.max_depth_m),
    altitudeM: figure(row.altitude_m),
    siteTypes: words(row.site_types),
    suitableFor: word(row.suitable_for),
    altNames: words(row.alt_names),
    description: text(row.description),
    wreckName: text(row.wreck_name),
    wreckSunkYear: figure(row.wreck_sunk_year),
    research: word(row.research),
    notice: word(row.notice),
    source: text(row.source),
    pictures: Array.isArray(row.pictures) ? row.pictures : [],
    updatedAt: text(row.updated_at),
  };
}

export function nearPlaces(value: unknown): NearPlace[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row: unknown) => {
    const placeEnd = isRow(row) ? end(row.end) : null;
    if (!isRow(row) || placeEnd === null) return [];
    return [
      {
        end: placeEnd,
        name: text(row.name),
        siteTypes: words(row.site_types),
        minDepthM: figure(row.min_depth_m),
        maxDepthM: figure(row.max_depth_m),
        research: word(row.research),
        notice: word(row.notice),
        ...position(row.latitude, row.longitude),
        distanceKm: figure(row.distance_km),
      } satisfies NearPlace,
    ];
  });
}

/** The dive centres that go to a site: the nearest of them, and how many there are. */
export interface CentresOfSite {
  total: number;
  nearest: (Pick<DiveCenter, 'name' | 'services' | 'agencies'> & { end: string; distanceKm: number | null })[];
}

function centresOf(value: unknown): CentresOfSite {
  const its = isRow(value) ? value : {};
  const nearest = (Array.isArray(its.nearest) ? (its.nearest as unknown[]) : []).flatMap((row) => {
    const itsEnd = isRow(row) ? end(row.end) : null;
    return !isRow(row) || itsEnd === null
      ? []
      : [{ end: itsEnd, name: text(row.name), services: words<Service>(row.services), agencies: words<Agency>(row.agencies), distanceKm: figure(row.distance_km) }];
  });
  return { total: Math.max(figure(its.total) ?? 0, nearest.length), nearest };
}

/** What became of a place that has no page of its own. */
export type Fate = { kind: 'merged'; end: string; name: string | null } | { kind: 'gone' } | { kind: 'none' };

/**
 * What the server answered about one place, read (file 16). A damaged part is left out and the rest stands.
 * An answer that cannot be told is `CatalogueUnavailable`, never *nobody has it*: a page that says a place
 * does not exist is kept, and shown to search engines.
 */
export function placeAnswer<T>(value: unknown, asked: string, active: (row: Row) => T | null): T | Fate {
  if (value === null) return { kind: 'none' };
  if (isRow(value)) {
    if (value.state === 'gone') return { kind: 'gone' };

    const survivor = value.state === 'merged' ? end(value.end) : null;
    if (survivor !== null) return { kind: 'merged', end: survivor, name: text(value.name) };

    const its = value.state === 'active' ? active(value) : null;
    if (its !== null) return its;
  }
  throw new CatalogueUnavailable(`${asked} answered something this website cannot read`);
}

/** What `website_site` answered. */
export const readSiteAnswer = (value: unknown): SiteAnswer =>
  placeAnswer(value, 'website_site', (row) => {
    const site = isRow(row.site) ? row.site : null;
    const id = site === null ? null : text(site.id);
    if (site === null || id === null) return null;
    const region = isRow(row.region) ? { id: text(row.region.id), name: text(row.region.name) } : null;
    return {
      kind: 'site' as const,
      site: publicSite(site, id),
      region: region?.id != null && region.name !== null ? { id: region.id, name: region.name } : null,
      details: parseSiteDetails(row.details),
      near: nearPlaces(row.near),
      centres: centresOf(row.centres),
    };
  });
