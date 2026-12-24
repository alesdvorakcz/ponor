import { router, useFocusEffect, useRoute } from 'expo-router';
import { useCallback, useRef } from 'react';

import { type PlaceKind } from '../domain/placePicker';
import { logDiveHref } from './logDiveLink';
import { isTask, useRootPages } from './rail';

/**
 * **Opens a new dive at the place a page shows** (#157), or `null` where there is none to offer: with a
 * page that is being filled in anywhere **under** this one. The picker's *See its page* and that page's
 * *Show on map* lead from a half-written dive to the map's sheet and on to any place, and a second new
 * dive over an unsaved one is what the rail does not offer either (`railOffersNewDive`). Asked of the
 * pages under this one and not of all of them: the form this opens lies over it, and the button must not
 * go from the page while the form slides in. A tab is not a page of the root stack and has none under it.
 *
 * **Two quick presses are one**: `router.push` is not idempotent, and the second form would be waiting
 * under the first once that was saved. Let go when the page is back in front, as in the pickers.
 */
export function useLogDive(): ((kind: PlaceKind, id: string) => void) | null {
  const pages = useRootPages();
  const { key } = useRoute();
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      opened.current = false;
    }, []),
  );
  const open = useCallback((kind: PlaceKind, id: string) => {
    if (opened.current) return;
    opened.current = true;
    router.push(logDiveHref(kind, id));
  }, []);
  return pages.slice(0, Math.max(0, pages.findIndex((page) => page.key === key))).some(isTask) ? null : open;
}
