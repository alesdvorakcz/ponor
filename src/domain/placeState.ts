import { ACTIVE_CATALOGUE_STATUS, PENDING_CATALOGUE_STATUS, PRIVATE_CATALOGUE_STATUS } from './types';

/**
 * **What a place's state is, for the diver looking at it** (#54) — the one module the page, the
 * lists and the picker ask, so none of them re-derives it from `status` and `rejectedAt` and
 * drifts from the others.
 *
 * - `public` — in the shared catalogue (or someone else's place: another diver's pending or
 *   private row never reaches this phone, and if one did it would not be this viewer's to word).
 * - `inReview` — shared by its creator, an admin has not checked it yet.
 * - `onlyYours` — kept private by its creator.
 * - `notAdded` — shared, then declined: it went back to private with a rejection stamp.
 */
export type PlaceState = 'public' | 'inReview' | 'onlyYours' | 'notAdded';

/** Who is looking: the same shape the picker already carries. */
export interface PlaceViewer {
  signedIn: boolean;
  userId: string | null;
}

/**
 * Whether the viewer made this place. A row still waiting to go up (`dirty`) is the viewer's own
 * — a signed-in diver's will be pushed, a guest's will not until they sign in. Otherwise it is
 * theirs only when the creator is the viewer; a null `createdBy` (an account since deleted, §5)
 * never equals a viewer without a user id.
 */
export function isOwnPlace(
  place: { createdBy: string | null; dirty: boolean },
  viewer: PlaceViewer,
): boolean {
  if (place.dirty) return true;
  return viewer.signedIn && viewer.userId !== null && place.createdBy === viewer.userId;
}

/**
 * The state of a place **for this viewer**. Only the viewer's own places carry a state worth
 * saying; everyone else's are `public`. An own `active` row that is still dirty is a guest's place
 * made before sharing was a choice: it goes up shared at sign-in, so it reads *in review*.
 */
export function placeStateOf(
  place: { status: string; rejectedAt: string | null; createdBy: string | null; dirty: boolean },
  viewer: PlaceViewer,
): PlaceState {
  if (!isOwnPlace(place, viewer)) return 'public';
  if (place.status === PENDING_CATALOGUE_STATUS) return 'inReview';
  if (place.status === PRIVATE_CATALOGUE_STATUS) return place.rejectedAt !== null ? 'notAdded' : 'onlyYours';
  if (place.status === ACTIVE_CATALOGUE_STATUS && place.dirty) return 'inReview';
  return 'public';
}
