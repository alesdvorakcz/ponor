import { Platform, useWindowDimensions } from 'react-native';

import { useRailFold } from './railFoldContext';

/**
 * **What the window leaves room for** (DESIGN.md §3, §0.6; #143), and the one place its lines are
 * written: no screen compares a width with a number of its own.
 *
 * 900 is the first: an iPad mini in PORTRAIT (744 pt) still reads better as one column (its
 * content area is barely wider than a large phone's), while an iPad in LANDSCAPE (1024 pt) is
 * comfortably wide enough for a fixed-width list column plus a readable detail pane beside it.
 * 900 itself counts as wide (`>=`), so the boundary has one unambiguous side.
 */
export const WIDE_FROM = 900;
/** From here the rail has its words; between this and `WIDE_FROM` its glyphs alone. */
export const RAIL_FULL_FROM = 1100;
export const RAIL_WIDTH = 220;
export const RAIL_NARROW_WIDTH = 72;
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
/** What a phone's bottom sheet is in a wide window (`useSheetCard`). */
export const SHEET_CARD = 400;
/** The empty logbook's two halves, whenever the window is wide: 404 + 64 + 392, and 16 on each side. */
export const EMPTY_TWO_HALVES = 892;

export type Rail = 'none' | 'narrow' | 'full';

export interface WindowLayout {
  /** Room for a list beside a dive, for cards in place of sheets, for a two-sided empty logbook. */
  wide: boolean;
  /** The tabs, as a rail on the left of every page (`AppRail`) or as the navigator's own bar. */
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
 * `browser` is the one thing a size cannot say. **On a device the rail also needs the window wider
 * than tall** (the owner's call, #143): an iPad held upright keeps the system's own tab bar, even a
 * 13-inch one, whose 1,032 is wide enough for the list beside a dive. A browser has no bar of its
 * own to keep, so its width alone decides.
 *
 * `folded` is the diver's own press (the owner's call, #143): the rail at its narrowest in a window
 * that has room for the whole one, and its width to the page. Under `RAIL_FULL_FROM` it changes
 * nothing, and waits there for a window that has the room.
 */
export function windowLayout(width: number, height: number, browser: boolean, folded = false): WindowLayout {
  const wide = isWide(width);
  const rail: Rail =
    !wide || (!browser && width <= height) ? 'none' : width < RAIL_FULL_FROM || folded ? 'narrow' : 'full';
  const taken = { none: 0, narrow: RAIL_NARROW_WIDTH, full: RAIL_WIDTH }[rail];
  return { wide, rail, pane: width - taken };
}

/**
 * Whether the page has room for two columns: Stats, and a dive. `besideList` is the dive that
 * stands next to the Dives list, which has the list's width less. Under `WIDE_FROM` never — a
 * window of 890 has the room and no rail, and is still the phone's layout.
 */
export function fitsTwoColumns({ wide, pane }: WindowLayout, besideList = false): boolean {
  return wide && pane - (besideList ? LIST_WIDTH : 0) >= TWO_COLUMNS_FROM;
}

/** Whether there is a fold to offer: a rail, in a window where the whole one fits. */
export function canFoldRail({ rail }: WindowLayout, width: number): boolean {
  return rail !== 'none' && width >= RAIL_FULL_FROM;
}

/**
 * The live version, over the window's current size. Re-renders whatever calls it as the device
 * turns or the window is dragged, since `useWindowDimensions` itself does.
 *
 * Deliberately not tested here: with `windowLayout` already pinned at its boundaries, this hook
 * has no logic of its own left to break.
 */
export function useWindowLayout(): WindowLayout {
  const { width, height } = useWindowDimensions();
  const { folded } = useRailFold();
  return windowLayout(width, height, Platform.OS === 'web', folded);
}

/** The one question most screens have. */
export function useWideLayout(): boolean {
  return useWindowLayout().wide;
}
