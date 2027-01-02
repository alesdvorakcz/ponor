import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { sitePicture, type SitePicture } from '../domain/sitePictures';
import { dropPicture, fetchPicture, keptPicture } from '../platform/pictures';
import { useForegroundReturn } from './useForegroundReturn';

/** A place's picture as a page has it now: `uri` once the file is here, `failed` when the last try for it was in vain. */
export interface ShownPicture {
  picture: SitePicture;
  uri: string | null;
  failed: boolean;
  /** The page could not draw the file: it is dropped, and had again at the next try. */
  onUnreadable: () => void;
}

/**
 * **The picture of a place for its page** (#267), or null for a place that has none. A page knows at once that a
 * picture is coming and how tall it is, since that came with the place; the file is kept from the last time or on
 * its way. Coming back to the app tries again for one that could not be had, one whose download was cut off by the
 * leaving too: the phone may only say so after the return.
 */
export function useSitePicture(pictures: unknown): ShownPicture | null {
  const picture = useMemo(() => sitePicture(pictures), [pictures]);
  const file = picture?.file ?? null;
  const here = useMemo(() => (file === null ? null : keptPicture(file)), [file]);
  // Tagged with its file, so that one place's answer is never read as another's.
  const [came, setCame] = useState<{ file: string; uri: string | null } | null>(null);
  const [tries, setTries] = useState(0);
  const answer = came !== null && came.file === file ? came : null;
  // What came after the page opened goes first: it may be that the kept file could not be drawn.
  const uri = answer === null ? here : answer.uri;
  const failed = answer !== null && uri === null;
  // Whether the diver came back while a try was under way.
  const returned = useRef(false);

  useForegroundReturn(() => {
    returned.current = true;
    if (failed) setTries((count) => count + 1);
  });

  useEffect(() => {
    if (file === null || (here !== null && tries === 0)) return;
    let current = true;
    returned.current = false;
    fetchPicture(file).then(
      (found) => current && setCame({ file, uri: found }),
      () => {
        if (!current) return;
        setCame({ file, uri: null });
        if (returned.current) setTries((count) => count + 1);
      },
    );
    return () => {
      current = false;
    };
  }, [file, here, tries]);

  const onUnreadable = useCallback(() => {
    if (file === null) return;
    dropPicture(file);
    setCame({ file, uri: null });
  }, [file]);

  return picture === null ? null : { picture, uri, failed, onUnreadable };
}
