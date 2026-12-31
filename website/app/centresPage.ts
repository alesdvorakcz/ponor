/**
 * **What a country's dive centres say** (#181, board b181 strip 11 A): a page beside the country's sites, with
 * an address of its own. Under a name stands what tells it from the others, since most have no address and
 * several share a name: what it offers, and how far it is from the nearest site we know.
 */
import { distanceKm } from '@app/domain/geo';
import { formatDistance } from '@app/format/display';

import { centrePath, centresPath } from './address';
import type { ListedCentre, ListedSite } from './catalogueLists';
import { centreNamed, servicesOf } from './centreWords';
import { joined, orNull, SEPARATOR } from './joined';
import { listAddress } from './listAddress';
import { HUNDRED, type ListSwitch, page as pageOf, type Page, switchOf } from './listPage';
import { placesMapData, type PlacesMapData } from './map/placesMapData';
import { named, type PlaceLine } from './placeWords';
import { text } from './text';

/** Past this a site says nothing of where a centre is: as far as *near* is for a site. */
const NEAR_KM = 50;

export interface CentresView extends Page {
  switch: ListSwitch | null;
  places: PlaceLine[];
  /** Every centre of the country, on whichever page it stands. */
  map: PlacesMapData | null;
  /** Tells the map of these centres from another country's: the next hundred has the same. */
  mapKey: string;
  before: string | null;
  next: { path: string; text: string } | null;
}

interface CentresOf {
  centres: readonly ListedCentre[];
  sites: readonly ListedSite[];
  page: number;
  /** The country's own address and name. */
  path: string;
  name: string;
}

type Placed = { latitude: number; longitude: number };
const isPlaced = <T extends { latitude: number | null; longitude: number | null }>(place: T): place is T & Placed => place.latitude !== null && place.longitude !== null;

/** Kilometres of one degree of latitude, a little fewer than there are anywhere. */
const DEGREE_KM = 110;

/**
 * The nearest site, if one is near. A country can have hundreds of both, and a distance is the dearest thing on
 * the page: a site further north or south than the nearest so far cannot be nearer, and is not measured.
 */
function nearestTo(centre: ListedCentre, sites: readonly (ListedSite & Placed)[]): string | null {
  if (!isPlaced(centre)) return null;
  let [nearest, least] = [null as ListedSite | null, NEAR_KM];
  for (const site of sites) {
    if (Math.abs(site.latitude - centre.latitude) * DEGREE_KM > least) continue;
    const far = distanceKm(centre, site);
    if (far < least) [nearest, least] = [site, far];
  }
  return nearest === null ? null : text.centre.from(formatDistance(least, 'metric'), named(nearest.name));
}

/** Null for a part of the list there is nothing in: a page nobody has. */
export function centresView({ centres, sites, page, path, name }: CentresOf): CentresView | null {
  const [itsPath, start] = [centresPath(path), (page - 1) * HUNDRED];
  const shown = centres.slice(start, start + HUNDRED);
  if (shown.length === 0) return null;
  const placed = sites.filter(isPlaced);
  // Each is made once, for its row and for its mark.
  const lines = new Map(
    centres.map((centre): [string, PlaceLine] => [
      centre.end,
      { path: centrePath(centre), name: centreNamed(centre.name), about: orNull(joined([servicesOf(centre), nearestTo(centre, placed)], SEPARATOR)), depth: null, end: null },
    ]),
  );
  const lineOf = ({ end }: ListedCentre): PlaceLine => lines.get(end)!;
  const at = (n: number) => listAddress(itsPath, { page: n, kind: null });
  const left = centres.length - start - shown.length;
  return {
    ...pageOf(
      at(page),
      [{ text: text.allSites, path: '/map' }, { text: text.countries, path: '/countries' }, ...(sites.length === 0 ? [] : [{ text: name, path }])],
      name,
      joined([`${name}: ${text.centre.many(centres.length)}`, page === 1 ? null : text.lists.page(page)], ', '),
      text.centre.ofCountry(name),
    ),
    switch: switchOf(path, sites.length, centres.length, 'centres'),
    places: shown.map(lineOf),
    map: placesMapData(centres.map((centre) => ({ ...centre, research: null })), lineOf),
    mapKey: itsPath,
    before: page === 1 ? null : at(page - 1),
    next: left <= 0 ? null : { path: at(page + 1), text: text.lists.next(Math.min(left, HUNDRED), centres.length) },
  };
}
