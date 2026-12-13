import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';

import { db } from '../db/client';
import { setRailFolded } from '../db/settings';
import { useStoredRailFold } from '../db/useStoredRailFold';
import { PageFoldContext, RailFoldContext } from './railFoldContext';
import { canFoldRail } from './useWideLayout';

export { useRailFold } from './railFoldContext';

/**
 * **The rail's fold, kept on this device** (#143, the owner's call): how much room the tabs take is
 * about the screen in front of the diver, so it is a local setting and never synced. The root
 * layout stands it around the rail and the pages, below the migration gate, because it reads the
 * `settings` table.
 *
 * Until the stored answer is here `waiting` is drawn, as it is until the tables are: the rail would
 * otherwise open wide and fold itself a moment later, with the whole page moving beside it. **Only
 * where there is a fold to offer**, so a phone's start waits for nothing, and only before the app
 * was first drawn: nothing takes it off the screen again.
 *
 * The press answers at once and is written behind it; a write that fails costs the next start its
 * memory and nothing else.
 */
export function RailFoldProvider({ waiting, children }: { waiting: ReactNode; children: ReactNode }) {
  const stored = useStoredRailFold();
  const [pressed, setPressed] = useState<boolean | null>(null);
  const folded = pressed ?? stored;
  const fold = useMemo(
    () => ({
      folded: folded === true,
      toggle: () => {
        setPressed(folded !== true);
        setRailFolded(db, folded !== true).catch(() => {});
      },
    }),
    [folded],
  );
  const { width } = useWindowDimensions();
  const [drawn, setDrawn] = useState(false);
  const ready = drawn || folded !== undefined || !canFoldRail(width);
  // React's own pattern for state derived from a changed input, as `EmptyState`'s level is.
  if (ready && !drawn) setDrawn(true);
  if (!ready) return waiting;
  return (
    <RailFoldContext.Provider value={fold}>
      <PagesFollow folded={fold.folded}>{children}</PagesFollow>
    </RailFoldContext.Provider>
  );
}

/**
 * The rail sets out at once and the pages follow (`PageFoldContext`). A component of its own, so that
 * it first stands once the stored answer is here, and no page is drawn by the one before it.
 */
function PagesFollow({ folded, children }: { folded: boolean; children: ReactNode }) {
  return <PageFoldContext.Provider value={useDeferredValue(folded)}>{children}</PageFoldContext.Provider>;
}
