import { createContext, useContext } from 'react';

/**
 * Whether the diver folded the rail to its glyphs, and the press that changes it (#143). A context
 * and not a read of its own in every screen: the rail and the page beside it have to agree about
 * the same 148 in the same frame. Open where nothing provides it, which is every screen rendered
 * by itself. `railFold.tsx` provides it; this file holds no database, because the stylesheet
 * reaches it through `useWideLayout`.
 */
export interface RailFold {
  folded: boolean;
  toggle: () => void;
}

export const RailFoldContext = createContext<RailFold>({ folded: false, toggle: () => {} });

export function useRailFold(): RailFold {
  return useContext(RailFoldContext);
}
