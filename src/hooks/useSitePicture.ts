import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { plainFile, sitePicture, type SitePicture } from '../domain/sitePictures';
import { dropPicture, fetchPicture, keptPicture } from '../platform/pictures';
import { useForegroundReturn } from './useForegroundReturn';
import { useWindowLayout } from './useWideLayout';

/** A place's picture as a page has it now: `uri` once the file is here, `failed` when the last try for it was in vain. */
export interface ShownPicture {
  picture: SitePicture;
  /** Which of its two files `uri` is: the one without the blurred top, for a page where the picture is a card. */
  plain: boolean;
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
  const plain = useWindowLayout().rail !== 'none';
  const file = picture === null ? null : plain ? plainFile(picture.file) : picture.file;
  const here = useMemo(() => (file === null ? null : keptPicture(file)), [file]);
  // Tagged with its file, so that one place's answer is never read as another's.
  const [came, setCame] = useState<{ file: string; uri: string | null } | null>(null);
  const [tries, setTries] = useState(0);
  const answer = came !== null && came.file === file ? came : null;
  // What came after the page opened goes first: it may be that the kept file could not be drawn.
  const uri = answer === null ? here : answer.uri;
  const failed = answer !== null && uri === null;
  // How the try stands, and whether the diver came back during it. A download that fails and the return may come one
  // right after the other, with no drawing between them: whichever is second has to know of the first.
  const attempt = useRef({ failed: false, returned: false });

  useForegroundReturn(() => {
    attempt.current.returned = true;
    if (attempt.current.failed) setTries((count) => count + 1);
  });

  useEffect(() => {
    attempt.current = { failed: false, returned: false };
    if (file === null || (here !== null && tries === 0)) return;
    let current = true;
    fetchPicture(file).then(
      (found) => current && setCame({ file, uri: found }),
      () => {
        if (!current) return;
        attempt.current.failed = true;
        setCame({ file, uri: null });
        if (attempt.current.returned) setTries((count) => count + 1);
      },
    );
    return () => {
      current = false;
    };
  }, [file, here, tries]);

  const onUnreadable = useCallback(() => {
    if (file === null) return;
    dropPicture(file);
    attempt.current.failed = true;
    setCame({ file, uri: null });
  }, [file]);

  return picture === null ? null : { picture, plain, uri, failed, onUnreadable };
}
