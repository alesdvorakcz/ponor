import { type PlaceViewer } from '../domain/placeState';
import { useAuthSession } from './useAuthSession';

/**
 * Who is looking at a place, in the terms `placeStateOf` reads (#54): signed in when there is a
 * session, and then that session's user. The one place a screen turns the auth state into a
 * viewer, so the lists and the map sheet cannot disagree about whose place a row is. The page of what the
 * diver added asks whose logbook the phone keeps as well (`useLogbookViewer`, #150).
 */
export function usePlaceViewer(): PlaceViewer {
  const { session } = useAuthSession();
  return { signedIn: session !== null, userId: session?.user.id ?? null };
}
