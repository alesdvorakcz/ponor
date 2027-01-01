/**
 * **A dive in the website's own words** (#181). They are the app's (`formatDiveDate`, `formatDepth`,
 * `formatDuration`, `depthBand`), and `diver.test.ts` holds them to it. Written again here because this is the one
 * part of the website that a browser makes, and the app's formatters bring every word the app has.
 */
import { isCalendarDate, normaliseTimeOfDay } from '@app/domain/datetime';

import { joined, SEPARATOR } from '../joined';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Where one colour of the depth scale ends and the next begins (`depthBandLimits`). */
const BAND_ENDS = [6, 12, 20, 30, 40];

export type Band = 1 | 2 | 3 | 4 | 5 | 6;

/** *12 May 2026*. What is no date stays as somebody typed it. */
export function dateWords(date: string): string {
  if (!isCalendarDate(date)) return date;
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

const isDepth = (metres: number | null): metres is number => metres !== null && Number.isFinite(metres) && metres >= 0;

export const depthWords = (metres: number | null): string | null => (isDepth(metres) ? `${metres.toFixed(1)} m` : null);

export const bandOf = (metres: number | null): Band | null => (isDepth(metres) ? ((BAND_ENDS.filter((end) => metres > end).length + 1) as Band) : null);

/** *09:40 · 42 min*. */
export const timesWords = (timeIn: string | null, minutes: number | null): string =>
  joined([normaliseTimeOfDay(timeIn), minutes === null || !Number.isFinite(minutes) ? null : `${Math.round(minutes)} min`], SEPARATOR);
