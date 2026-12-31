import { useEffect, useState } from 'react';

import type { CatalogueDownload } from '../cloud/catalogueDownload';
import { carriesOtherPlace, lastDiveAt, type PlaceToLog } from '../domain/logFromPlace';
import { pointOf, type MapPoint } from '../domain/mapSites';
import type { PlaceKind } from '../domain/placePicker';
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
 *
 * **A place that is not here may be on its way** (#181): a link names one in a browser that has never
 * opened the app, and the first `download` is still running. The answer is `ready` at once, so the form
 * opens, and `awaited` says which kind of place is to come. It is asked for again each time the download
 * moves on, and only when that is over is one that is not found not here. **The last dive's place can come
 * as late**, so how far apart the two are is measured again then as well.
 */
export function usePlaceToLog(
  from: PressedPlace | null,
  last: Pick<Dive, 'siteId' | 'centerId'> | null | undefined,
  download: CatalogueDownload,
): Answer & { readonly ready: boolean; readonly awaited: PlaceKind | null } {
  const kind = from?.kind ?? null;
  const id = from?.id ?? null;
  const siteId = last?.siteId ?? null;
  const centerId = last?.centerId ?? null;
  const asked = kind === null || last === undefined ? null : JSON.stringify([kind, id, siteId, centerId]);
  // `during`: how the download was going when the read was made.
  const [read, setRead] = useState<{ asked: string; during: CatalogueDownload; answer: Answer } | null>(null);
  // Looked for among all the places this phone is to hold, so a later read could add nothing.
  const settled = read !== null && read.asked === asked && read.during === 'done';

  useEffect(() => {
    if (settled || asked === null || kind === null || id === null) return;
    let wanted = true;
    void readPlaceToLog({ kind, id }, siteId, centerId).then(({ found, last: lastAt }) => {
      if (!wanted) return;
      setRead((before) => {
        const held = before?.answer.pressed ?? null;
        const pressed = held !== null && held.kind === kind && held.place.id === id ? held : found;
        const answer = pressed === null ? NO_PLACE : { pressed, carriesOther: carriesOtherPlace(lastAt, pointOf(pressed.place)) };
        return { asked, during: download, answer };
      });
    });
    return () => {
      wanted = false;
    };
  }, [asked, kind, id, siteId, centerId, download, settled]);

  if (kind === null) return { ready: true, awaited: null, ...NO_PLACE };
  const missing = read !== null && read.answer.pressed === null && read.during !== 'done';
  // Whether it is on its way or not here is not known: how the download is going was unread when the place
  // was looked for, and it is unread still, or it was over all the time.
  if (missing && (download === 'unread' || (download === 'done' && read.during === 'unread'))) return { ready: false, awaited: null, ...NO_PLACE };
  // Said on through a read for a newer last dive: the place is still to come.
  const awaited = missing ? kind : null;
  if (read === null || read.asked !== asked) return { ready: false, awaited, ...NO_PLACE };
  return { ready: true, awaited, ...read.answer };
}
