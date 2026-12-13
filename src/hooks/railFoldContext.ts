import { createContext, useContext } from 'react';

/**
 * Whether the diver folded the rail to its glyphs, and the press that changes it (#143). A context
 * and not a read of its own in every screen: the rail and the page beside it have to agree about
 * the same 148. Open where nothing provides it, which is every screen rendered
 * by itself. `railFold.tsx` provides it; this file holds no database, because the stylesheet
 * reaches it through `useWideLayout`.
 */
export interface RailFold {
  folded: boolean;
  toggle: () => void;
}

export const RailFoldContext = createContext<RailFold>({ folded: false, toggle: () => {} });

/**
 * The same answer as the pages hear it (`useWindowLayout`): a step behind the rail's. A page
 * decides its columns by it, and redrawing a list and a dive takes longer than a frame, so in one
 * go the press would wait for both before anything moved. **A context of its own**, because what
 * reads the rail's is drawn again with the rail, whatever it does with the answer.
 */
export const PageFoldContext = createContext(false);

export function useRailFold(): RailFold {
  return useContext(RailFoldContext);
}
