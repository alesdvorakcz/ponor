import type { SiteFigures } from '../cloud/reviews';
import { CONDITION_SCALE_VALUES, VISIBILITY_VALUES, type ConditionLevel } from '../domain/types';
import { t } from '../i18n';
import { formatSiteRange } from './display';
import type { UnitSystem } from './units';

/**
 * **A figure the divers' dives come to** (#43), worded for the two places it can stand: `beside`, under what the
 * sources say (*divers: 12–28 m · 18 dives*), or `alone` as the row's own value with `from` under it (*from
 * divers · 18 dives*), where no source says anything.
 */
export interface DiversLine {
  beside: string;
  alone: string;
  from: string;
}

const line = (value: string, alone: string, count: number): DiversLine => ({
  beside: t('site.divers.beside', { value, count }),
  alone,
  from: t('site.divers.from', { count }),
});

/** The metres they gave when enough of them did, else the word most of them chose. */
export function diversVisibility({ visibilityM, visibility }: SiteFigures, units: UnitSystem): DiversLine | null {
  const range = visibilityM === null ? null : formatSiteRange(visibilityM.low, visibilityM.high, 'visibility', units);
  if (range !== null && visibilityM !== null) return line(range, range, visibilityM.dives);
  const word = VISIBILITY_VALUES.find((value) => value === visibility?.value);
  if (word === undefined || visibility === null) return null;
  return line(t(`site.divers.visibility.${word}`), t(`site.divers.visibilityAlone.${word}`), visibility.dives);
}

export function diversCurrent({ current }: SiteFigures): DiversLine | null {
  if (current === null || !(CONDITION_SCALE_VALUES as readonly number[]).includes(current.value)) return null;
  const level = current.value as ConditionLevel;
  return line(t(`site.divers.current.${level}`), t(`site.divers.currentAlone.${level}`), current.dives);
}

export function diversWater({ waterTempC }: SiteFigures, units: UnitSystem): DiversLine | null {
  const range = waterTempC === null ? null : formatSiteRange(waterTempC.low, waterTempC.high, 'temperature', units);
  return range === null || waterTempC === null ? null : line(range, range, waterTempC.dives);
}
