import { pickerGroups, NO_REGION_NAMES, type PickerInput, type PickerPlace, type PickerRow } from './placePicker';
import { foldForMatching, searchDives } from './search';
import { type Dive } from './types';

/**
 * **What one typed word finds, in three groups** (#165, DESIGN.md §0.6): the sites, the diver's own
 * dives, the centres. In that order, which is the one of the design canvas's screen 10 and the owner's
 * pick 3 B on board b160.
 */
export const SEARCH_GROUPS = ['sites', 'dives', 'centres'] as const;
export type SearchGroupKey = (typeof SEARCH_GROUPS)[number];

/** A place the word found, and whether the diver has dived there, which decides what its row says. */
export interface FoundPlace {
  row: PickerRow;
  dived: boolean;
}

interface Found<K extends SearchGroupKey, R> {
  key: K;
  /** How many the word found, drawn or not: the figure in the group's heading. */
  count: number;
  /** The ones to draw. Fewer than `count` while the rest wait behind *Show all N*. */
  rows: R[];
}
export type SearchGroup = Found<'sites' | 'centres', FoundPlace> | Found<'dives', Dive>;

/** How many rows a group shows while others stand under it: with the keyboard up, two groups at once. */
export const SEARCH_SHOWN = 3;

/** How many rows of `count` a group draws. A fourth is drawn rather than put behind a row as tall as it. */
export function shownOf(count: number, whole: boolean): number {
  return whole || count <= SEARCH_SHOWN + 1 ? count : SEARCH_SHOWN;
}

export interface SearchInput {
  query: string;
  dives: readonly Dive[];
  sites: readonly PickerPlace[];
  centres: readonly PickerPlace[];
  viewer: PickerInput['viewer'];
  today: string;
  /** Each region's folded name by its id, as the picker takes it: a region's name finds its sites (#93). */
  foldedRegionNames: PickerInput['foldedRegionNames'];
  /** The groups whose *Show all N* was pressed. */
  opened: ReadonlySet<SearchGroupKey>;
  /**
   * Whether the three tables are here whole. When something is missing from them — a first download still
   * running, a read that failed — a sentence under the groups says so, and a group that stands alone keeps
   * to its three, or the sentence would stand under a whole logbook. So it does before a table has answered,
   * which may yet put a group beside it.
   */
  complete: boolean;
}

/**
 * The groups with anything in them, in `SEARCH_GROUPS`' order; none for a blank query, which searches
 * nothing (`SearchScreen` offers the two lists then).
 *
 * **A place is found, and stands, as when one is chosen for a dive**: `pickerGroups` answers for both, so
 * where the diver has dived comes first, then names that begin with the word, and a site is found by its
 * other names and its region as well. A dive is found as the Dives tab always found one (`searchDives`),
 * in the logbook's own order.
 *
 * **One group alone is listed whole**: nothing stands under it to make room for, and a search for a buddy
 * reads as it did when this page found dives only.
 */
export function searchGroups(input: SearchInput): SearchGroup[] {
  if (foldForMatching(input.query) === '') return [];
  const places = (kind: PickerInput['kind'], rows: readonly PickerPlace[]): FoundPlace[] =>
    pickerGroups({
      kind,
      places: rows,
      dives: input.dives,
      query: input.query,
      selectedId: null,
      selectedName: null,
      near: null,
      showAllNear: false,
      nearSite: null,
      viewer: input.viewer,
      today: input.today,
      foldedRegionNames: kind === 'site' ? input.foldedRegionNames : NO_REGION_NAMES,
    }).flatMap((group) => group.rows.map((row) => ({ row, dived: group.key === 'dived' })));

  const sites = places('site', input.sites);
  const dives = searchDives([...input.dives], input.query);
  const centres = places('center', input.centres);
  const counts: Record<SearchGroupKey, number> = { sites: sites.length, dives: dives.length, centres: centres.length };
  const alone = input.complete && SEARCH_GROUPS.filter((key) => counts[key] > 0).length === 1;

  return SEARCH_GROUPS.filter((key) => counts[key] > 0).map((key): SearchGroup => {
    const count = counts[key];
    const shown = shownOf(count, alone || input.opened.has(key));
    if (key === 'dives') return { key, count, rows: dives.slice(0, shown) };
    return { key, count, rows: (key === 'sites' ? sites : centres).slice(0, shown) };
  });
}
