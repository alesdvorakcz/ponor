import { useContext } from 'react';
import { useWindowDimensions } from 'react-native';

import { PageFoldContext } from './railFoldContext';

/**
 * **What the window leaves room for** (DESIGN.md §3, §0.6; #143), and the one place its lines are
 * written: no screen compares a width with a number of its own.
 *
 * At 900 a list fits beside the dive that is open: an iPad mini in PORTRAIT (744 pt) still reads
 * better as one column, while an iPad in LANDSCAPE (1024 pt) is comfortably wide enough for a
 * fixed-width list column plus a readable detail pane. 900 itself counts as wide (`>=`), so the
 * boundary has one unambiguous side.
 */
export const WIDE_FROM = 900;
/**
 * From here the tabs are the rail, whichever way the window stands (the owner's call, #143), and
 * under it the navigator's own bar. No phone held upright is this wide and every iPad is, so there
 * are two ways to meet the tabs and not three: iPadOS draws the system's bar along the TOP of a
 * window, in words alone, and the narrowest window it does that to is wider than this.
 */
export const RAIL_FROM = 600;
/** From here the rail has its words; between this and `RAIL_FROM` its glyphs alone. */
export const RAIL_FULL_FROM = 1100;
export const RAIL_WIDTH = 220;
export const RAIL_NARROW_WIDTH = 72;
/**
 * The height the rail needs with its clearances as everywhere else: 48 over it, the fold's 48 and 12
 * under it, four rows of 48 with 4 between, the button's 48, and 24. **A lower window is a phone on its
 * side in a browser**, and there it gives up its edges, so that the fourth tab is in sight
 * down to 320 high and not under the button.
 */
export const RAIL_HIGH_FROM = 384;
/** The Dives list when a dive stands beside it, and the map's card, which is a list of dives too. */
export const LIST_WIDTH = 372;
/** The measure every page reads at, in any pane wider than that. */
export const PAGE_COLUMN = 640;
/**
 * The pane a second column needs. **It is exactly what the full rail leaves at `RAIL_FULL_FROM`**,
 * and that is why it is this number: the pane shrinks by 148 there, and with a higher line a
 * window being dragged wider would gain the second column, lose it at 1,100 and gain it again.
 */
export const TWO_COLUMNS_FROM = RAIL_FULL_FROM - RAIL_WIDTH;
/** How wide each of the two pages with a second column grows, and no wider. */
export const DIVE_TWO_COLUMNS = 912;
export const STATS_TWO_COLUMNS = 924;
/** What a phone's bottom sheet is in a window with the rail (`useSheetCard`). */
export const SHEET_CARD = 400;
/** The empty logbook's two halves, whenever the window is wide: 404 + 64 + 392, and 16 on each side. */
export const EMPTY_TWO_HALVES = 892;

export type Rail = 'none' | 'narrow' | 'full';

export interface WindowLayout {
  /** Room for a list beside a dive, and for a two-sided empty logbook. */
  wide: boolean;
  /**
   * The tabs, as a rail on the left of every page (`AppRail`) or, at `none`, as the navigator's own
   * bar. `none` is also the phone's one sign: what is a sheet there is a card anywhere else.
   */
  rail: Rail;
  /** The width a page stands in: the window less the rail. */
  pane: number;
}

/**
 * Pure, separate from the hooks below, because THIS is the part that can be wrong: it is pinned at
 * each of its lines without rendering anything (`useWideLayout.test.ts`).
 */
export function isWide(width: number): boolean {
  return width >= WIDE_FROM;
}

/**
 * `folded` is the diver's own press (the owner's call, #143): the rail at its narrowest in a window
 * that has room for the whole one, and its width to the page. Under `RAIL_FULL_FROM` it changes
 * nothing, and waits there for a window that has the room.
 */
export function windowLayout(width: number, folded = false): WindowLayout {
  const rail: Rail = width < RAIL_FROM ? 'none' : width < RAIL_FULL_FROM || folded ? 'narrow' : 'full';
  const taken = { none: 0, narrow: RAIL_NARROW_WIDTH, full: RAIL_WIDTH }[rail];
  return { wide: isWide(width), rail, pane: width - taken };
}

/**
 * Whether the page has room for two columns: Stats, and a dive. `besideList` is the dive that
 * stands next to the Dives list, which has the list's width less. Under `WIDE_FROM` never.
 */
export function fitsTwoColumns({ wide, pane }: WindowLayout, besideList = false): boolean {
  return wide && pane - (besideList ? LIST_WIDTH : 0) >= TWO_COLUMNS_FROM;
}

/** Whether there is a fold to offer: a window where the whole rail fits. */
export function canFoldRail(width: number): boolean {
  return width >= RAIL_FULL_FROM;
}

/**
 * The live version for a page, over the window's current size. Re-renders whatever calls it as the device
 * turns or the window is dragged, since `useWindowDimensions` itself does.
 *
 * Deliberately not tested here: with `windowLayout` already pinned at its boundaries, this hook
 * has no logic of its own left to break.
 */
export function useWindowLayout(): WindowLayout {
  const { width } = useWindowDimensions();
  return windowLayout(width, useContext(PageFoldContext));
}

/** Whether two things fit side by side: a list and a dive, or the empty logbook's halves. */
export function useWideLayout(): boolean {
  return useWindowLayout().wide;
}
