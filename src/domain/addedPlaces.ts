import { pointOf } from './mapSites';
import { isOwnPlace, placeStateOf, type PlaceState, type PlaceViewer } from './placeState';
import { browseCatalogue } from './search';
import { type DiveCenter, type DiveSite } from './types';

/**
 * **What a diver added, by where each place stands** (#150): the page *Added by you*, and the count of its
 * row on the search page.
 *
 * Nothing here is stored. Whose a place is and how it stands are `placeState.ts`' answers over rows the
 * phone already holds, and a merged or a hidden place is not among those rows at all (`pickable`,
 * db/catalogue.ts), so the page counts what exists (the owner's pick 3 A on board b150).
 */

/** The groups in the order they stand: what only the diver sees first, where there is something to do. */
export const ADDED_GROUPS = ['onlyYours', 'inReview', 'notAdded', 'public'] as const satisfies readonly PlaceState[];

interface Added<K extends 'site' | 'center', Place> {
  kind: K;
  place: Place;
  state: PlaceState;
  /** Whether anybody could be shown where it is: a place without a position cannot be shared (§5). */
  hasPosition: boolean;
}
export type AddedPlace = Added<'site', DiveSite> | Added<'center', DiveCenter>;

export interface AddedGroup {
  state: PlaceState;
  places: AddedPlace[];
}

/** Every site and centre this diver added, whatever became of it. */
export function addedPlaces(sites: readonly DiveSite[], centres: readonly DiveCenter[], viewer: PlaceViewer): AddedPlace[] {
  const standing = (place: DiveSite | DiveCenter) => ({ state: placeStateOf(place, viewer), hasPosition: pointOf(place) !== null });
  return [
    ...sites.filter((place) => isOwnPlace(place, viewer)).map((place): AddedPlace => ({ kind: 'site', place, ...standing(place) })),
    ...centres.filter((place) => isOwnPlace(place, viewer)).map((place): AddedPlace => ({ kind: 'center', place, ...standing(place) })),
  ];
}

/**
 * The places a typed word finds, in their groups; a blank word finds them all, and a group with nothing in it
 * is not one. **Found and ordered as the two lists do it** (`browseCatalogue`): by any name a site goes by, by
 * its region's, and along one alphabet, in which the sites and the centres of a group stand together.
 */
export function addedGroups(
  added: readonly AddedPlace[],
  query: string,
  foldedRegionNames: ReadonlyMap<string, string>,
): AddedGroup[] {
  const rows = added.map((one) => ({
    id: one.place.id,
    name: one.place.name,
    altNames: one.kind === 'site' ? one.place.altNames : null,
    region: one.kind === 'site' && one.place.regionId !== null ? (foldedRegionNames.get(one.place.regionId) ?? null) : null,
    one,
  }));
  const found = browseCatalogue(rows, query, (row) => row.region).map((row) => row.one);
  return ADDED_GROUPS.map((state) => ({ state, places: found.filter((one) => one.state === state) })).filter((group) => group.places.length > 0);
}
