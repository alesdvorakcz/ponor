import { useEffect, useState } from 'react';

import type { PlaceKind } from '../domain/placePicker';
import { getDiveCenter, getDiveSite } from './catalogue';
import { db } from './client';

/**
 * **Whether a place is not on this device, asked of the place itself** (#181), for a page about to say
 * so. The list the page reads is read again up to a window after its table changed
 * (`LIVE_READ_WINDOW_MS`), so just after the first download it still lacks what the last page of that
 * brought, and *not found* would stand there for a moment before the page opened.
 *
 * `asks` is true once every place is here and the list has none by this id. False until the answer is in;
 * a read that fails leaves the list's word standing.
 */
export function usePlaceMissing(kind: PlaceKind, id: string, asks: boolean): boolean {
  const asked = `${kind} ${id}`;
  const [missing, setMissing] = useState<string | null>(null);

  useEffect(() => {
    if (!asks) return undefined;
    let wanted = true;
    const read: Promise<object | null> = kind === 'site' ? getDiveSite(db, id) : getDiveCenter(db, id);
    void read.catch(() => null).then((place) => {
      if (wanted && place === null) setMissing(asked);
    });
    return () => {
      wanted = false;
    };
  }, [asks, asked, kind, id]);

  return asks && missing === asked;
}
