import { type PlaceViewer } from '../domain/placeState';
import { useLogbookOwner } from './useLogbookOwner';
import { usePlaceViewer } from './usePlaceViewer';

/**
 * **Whose own places a list on this phone holds** (#150): the signed-in diver's, and while nobody is signed
 * in, those of the diver whose logbook the phone keeps (#115). A session can end by itself, and the places
 * that account added are still here beside its dives; asked of `usePlaceViewer` alone, the list would call
 * them nobody's and say that nothing was ever added.
 *
 * For a list of what a diver added and for nothing else. What may be changed or shared is asked of who is
 * signed in now.
 */
export function useLogbookViewer(): PlaceViewer {
  const viewer = usePlaceViewer();
  const owner = useLogbookOwner();
  return viewer.signedIn || owner === null ? viewer : { signedIn: true, userId: owner.id };
}
