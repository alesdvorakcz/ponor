import { useEffect, useMemo, useState } from 'react';

import { sitePicture, type SitePicture } from '../domain/sitePictures';
import { fetchPicture, keptPicture } from '../platform/pictures';
import { useForegroundReturn } from './useForegroundReturn';

/** A place's picture as a page has it now: `uri` once the file is here, `failed` when the last try for it was in vain. */
export interface ShownPicture {
  picture: SitePicture;
  uri: string | null;
  failed: boolean;
}

/**
 * **The picture of a place for its page** (#267), or null for a place that has none. A page knows at once that a
 * picture is coming and how tall it is, since that came with the place; the file is kept from the last time or on
 * its way. Coming back to the app tries again for one that could not be had.
 */
export function useSitePicture(pictures: unknown): ShownPicture | null {
  const picture = useMemo(() => sitePicture(pictures), [pictures]);
  const file = picture?.file ?? null;
  const here = useMemo(() => (file === null ? null : keptPicture(file)), [file]);
  // Tagged with its file, so that one place's answer is never read as another's.
  const [came, setCame] = useState<{ file: string; uri: string | null } | null>(null);
  const [tries, setTries] = useState(0);
  const answer = came !== null && came.file === file ? came : null;
  const uri = here ?? answer?.uri ?? null;
  const failed = uri === null && answer !== null;

  useForegroundReturn(() => {
    if (failed) setTries((count) => count + 1);
  });

  useEffect(() => {
    if (file === null || here !== null) return;
    let current = true;
    fetchPicture(file).then(
      (found) => current && setCame({ file, uri: found }),
      () => current && setCame({ file, uri: null }),
    );
    return () => {
      current = false;
    };
  }, [file, here, tries]);

  return picture === null ? null : { picture, uri, failed };
}
