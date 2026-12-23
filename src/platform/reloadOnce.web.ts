/**
 * **Asks for the page anew, once** (#142): for a tab that finds it is an older version of the app than
 * the one that last had the logbook (`db/client.web.ts`). Web only, with no twin.
 *
 * Once, because the server may itself have gone back to an older version, and a page that reloads for
 * ever is worse than one that says it could not open. The mark lives as long as the tab does, and goes
 * as soon as an opening succeeds, so the next newer version is met the same way.
 */
const MARK = 'ponor.reloaded';

/** Reloads the page and says so, or answers `false` when this tab has just done that and it did not help. */
export function reloadOnce(): boolean {
  try {
    if (sessionStorage.getItem(MARK) !== null) return false;
    sessionStorage.setItem(MARK, '1');
  } catch {
    // Without a mark there is no telling a first time from a second.
    return false;
  }
  location.reload();
  return true;
}

/** The logbook opened: whatever reload came before has done its work. */
export function reloadHelped(): void {
  try {
    sessionStorage.removeItem(MARK);
  } catch {
    // No storage, and so no mark.
  }
}
