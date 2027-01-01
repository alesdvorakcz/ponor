import { type DiveSite } from '../domain/types';
import { wordsOf } from '../domain/words';
import { t } from '../i18n';
import { formatAltitude, formatPlaceToken, formatSiteRange } from './display';
import { type UnitSystem } from './units';

/** One large figure: what it is, the figure, and its unit when it has one. */
export interface PlaceFigure {
  label: string;
  value: string;
  unit: string | null;
}

/** From here a dive is planned as one at altitude, so how high the place lies is worth a glance. */
export const ALTITUDE_FROM_M = 300;
const MOST = 3;

/** `16–30 m` in its two parts: the unit is drawn smaller. */
const figure = (label: string, said: string | null): PlaceFigure[] => {
  if (said === null) return [];
  const at = said.lastIndexOf(' ');
  return [at < 0 ? { label, value: said, unit: null } : { label, value: said.slice(0, at), unit: said.slice(at + 1) }];
};

/**
 * **The large figures under a place's name** (#267, DESIGN.md §0.6): its depth, the year a wreck sank, the altitude of
 * a mountain lake, and the way in. The depth is called *Site depth*, as its row is: the line over the figures says the
 * diver's own deepest dive here (§6). At most three, and only what is known. All of them are on the place itself, so none
 * arrives later and moves the page. The way in is there when there is one: two of them make no glance.
 */
export function placeFigures(
  site: Pick<DiveSite, 'minDepthM' | 'maxDepthM' | 'wreckSunkYear' | 'altitudeM' | 'entry'>,
  units: UnitSystem,
): PlaceFigure[] {
  const ways = wordsOf(site.entry);
  return [
    ...figure(t('field.siteDepth'), formatSiteRange(site.minDepthM, site.maxDepthM, 'depth', units)),
    ...(site.wreckSunkYear === null ? [] : [{ label: t('field.wreckSunkYear'), value: String(site.wreckSunkYear), unit: null }]),
    ...((site.altitudeM ?? 0) < ALTITUDE_FROM_M ? [] : figure(t('field.altitude'), formatAltitude(site.altitudeM, units))),
    ...(ways.length === 1 ? [{ label: t('field.entry'), value: formatPlaceToken('entry', ways[0] as string), unit: null }] : []),
  ].slice(0, MOST);
}
