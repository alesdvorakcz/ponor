import { useEffect } from 'react';
import { useLocation } from 'react-router';

import type { DivesAt } from './readDives';
import { lookForDiver, watchDiver } from './useDiver';

/** Keeps the page right about who is signed in, from its first moment in the browser and on every page after it (#181). */
export function DiverWatch({ where: { url, key } }: { where: DivesAt }) {
  useEffect(() => watchDiver({ url, key }), [url, key]);
  const { pathname } = useLocation();
  useEffect(() => lookForDiver(), [pathname]);
  return null;
}
