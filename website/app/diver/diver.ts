/**
 * **A diver's dives, by the place they were at** (#181), made in their browser out of what it read
 * (`readDives.ts`). Every rule is the app's: which dives are a site's, which number a dive has, and where a dive
 * belongs whose site was merged into another before the app has moved it.
 */
import { divesOfRow } from '@app/domain/catalogueDives';
import { assignDiveNumbers, compareDiveOrder } from '@app/domain/diveNumber';
import { type MergeRow, resolveMergeTargets } from '@app/domain/merges';
import { siteDiveLookup } from '@app/domain/siteDives';
import type { Dive } from '@app/domain/types';

import { appLinks } from '../appLinks';
import { joined, SEPARATOR } from '../joined';
import { endFromParam, placeEnd } from '../placeEnd';
import { type Band, bandOf, dateWords, depthWords, timesWords } from './diveWords';

/** What of a dive is read: its place, what its number rests on, and what its row says. */
export type DiveOfDiver = Pick<Dive, 'id' | 'date' | 'timeIn' | 'manualOrder' | 'createdAt' | 'siteId' | 'siteName' | 'maxDepthM' | 'durationMin'>;

/** One dive, every word of its row. */
export interface MyDive {
  id: string;
  /** Its page in the app. */
  path: string;
  date: string;
  /** *#14 · 09:40 · 42 min*. */
  about: string;
  depth: string | null;
  /** The depth's own colour (DESIGN.md §0.1). */
  band: Band | null;
}

/** A place as a list or a map has it. */
export interface AtPlace {
  path: string;
  name: string;
}

export interface Diver {
  /** Whose they are. */
  user: string;
  /** How many of their dives were at a place. None at anything that is no dive site. */
  at: (place: AtPlace) => number;
  /** Those dives, newest first. */
  divesAt: (place: AtPlace) => MyDive[];
  /** The day of the last of them. */
  last: (place: AtPlace) => string | null;
}

const SITE = '/site/';

export function diverOf({ user, dives, divesBefore, merges }: { user: string; dives: readonly DiveOfDiver[]; divesBefore: unknown; merges: readonly MergeRow[] }): Diver {
  const numbers = assignDiveNumbers([...dives], divesBefore);
  const survivors = resolveMergeTargets(merges);
  // A page is told by the end of its site's id, which is all its address has.
  const placed = [...dives]
    .sort((a, b) => compareDiveOrder(b, a))
    .map((dive) => ({ ...dive, siteId: dive.siteId === null ? null : placeEnd(survivors.get(dive.siteId) ?? dive.siteId) }));
  const bySite = siteDiveLookup(placed);
  const of = ({ path, name }: AtPlace) => {
    const end = path.startsWith(SITE) ? endFromParam(path.slice(SITE.length)) : null;
    return end === null ? [] : divesOfRow(bySite, { id: end, name });
  };

  return {
    user,
    at: (place) => of(place).length,
    divesAt: (place) =>
      of(place).map(({ id, date, timeIn, durationMin, maxDepthM }) => ({
        id,
        path: appLinks.dive(id),
        date: dateWords(date),
        about: joined([`#${numbers.get(id) ?? ''}`, timesWords(timeIn, durationMin)], SEPARATOR),
        depth: depthWords(maxDepthM),
        band: bandOf(maxDepthM),
      })),
    last: (place) => {
      const [newest] = of(place);
      return newest === undefined ? null : dateWords(newest.date);
    },
  };
}
