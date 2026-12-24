import { useEffect, useState } from 'react';

import { carriesOtherPlace, lastDiveAt, type PlaceToLog } from '../domain/logFromPlace';
import { pointOf, type MapPoint } from '../domain/mapSites';
import type { Dive } from '../domain/types';
import type { PressedPlace } from '../navigation/logDiveLink';
import { getDiveCenter, getDiveSite } from './catalogue';
import { db } from './client';

interface Answer {
  /** The place, as the diver sees it (#55); `null` for *+*, and for one this phone does not hold. */
  readonly pressed: PlaceToLog | null;
  /** Whether the last dive's other place comes along (`carriesOtherPlace`). True without a place: nothing says to drop it. */
  readonly carriesOther: boolean;
}

const NO_PLACE: Answer = { pressed: null, carriesOther: true };

/** A read that failed is a place that is not there: the dive is what is being logged (§1). */
const orNull = <T>(read: Promise<T | null>): Promise<T | null> => read.catch(() => null);

/** The place as this phone holds it now, and where the last dive was. */
async function readPlaceToLog(
  from: PressedPlace,
  siteId: string | null,
  centerId: string | null,
): Promise<{ found: PlaceToLog | null; last: MapPoint | null }> {
  const [found, site, center] = await Promise.all([
    from.kind === 'site'
      ? orNull(getDiveSite(db, from.id)).then((place): PlaceToLog | null => place && { kind: 'site', place })
      : orNull(getDiveCenter(db, from.id)).then((place): PlaceToLog | null => place && { kind: 'center', place }),
    siteId === null ? null : orNull(getDiveSite(db, siteId)),
    centerId === null ? null : orNull(getDiveCenter(db, centerId)),
  ]);
  return { found, last: lastDiveAt(site, center) };
}

/**
 * **What a dive logged from a place starts from** (#157): the place, and whether the last dive's other
 * one comes along.
 *
 * Read once rather than live: the form puts it in its seed, and a row that changed under a half-filled
 * form must not move it. `last` is the dive the form carries over from, `null` for a diver with none and
 * `undefined` until that is known. `ready` is false until everything has been read **for these ids**, so
 * a newer last dive is waited for again and a late answer about the old one is dropped.
 *
 * **Once found, the place stays the answer**, as it was read, even when a later read no longer finds it
 * or fails: the form is half filled at that place, and what the last dive's other one is measured from
 * must be the place the form holds.
 */
export function usePlaceToLog(
  from: PressedPlace | null,
  last: Pick<Dive, 'siteId' | 'centerId'> | null | undefined,
): Answer & { readonly ready: boolean } {
  const kind = from?.kind ?? null;
  const id = from?.id ?? null;
  const siteId = last?.siteId ?? null;
  const centerId = last?.centerId ?? null;
  const asked = kind === null || last === undefined ? null : JSON.stringify([kind, id, siteId, centerId]);
  const [read, setRead] = useState<{ asked: string; answer: Answer } | null>(null);

  useEffect(() => {
    if (asked === null || kind === null || id === null) return;
    let wanted = true;
    void readPlaceToLog({ kind, id }, siteId, centerId).then(({ found, last: lastAt }) => {
      if (!wanted) return;
      setRead((before) => {
        const pressed = found ?? before?.answer.pressed ?? null;
        const answer = pressed === null ? NO_PLACE : { pressed, carriesOther: carriesOtherPlace(lastAt, pointOf(pressed.place)) };
        return { asked, answer };
      });
    });
    return () => {
      wanted = false;
    };
  }, [asked, kind, id, siteId, centerId]);

  if (kind === null) return { ready: true, ...NO_PLACE };
  if (read === null || read.asked !== asked) return { ready: false, ...NO_PLACE };
  return { ready: true, ...read.answer };
}
