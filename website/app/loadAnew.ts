const KEY = 'ponor-loaded-anew';
/** Trouble within this long of the last time is the same trouble, and the page would load itself for ever. */
const SAME_TROUBLE_MS = 60_000;

/** Loads the page anew, unless it has just done so. Answers whether it does. */
export function loadAnew(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? -Infinity);
    if (Date.now() - last < SAME_TROUBLE_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Nowhere to remember it, so it could not be known the next time.
    return false;
  }
  window.location.reload();
  return true;
}
