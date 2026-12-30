type Page = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

/**
 * Calls `done` once the page has been in front for `ms`, not counting the time its tab is behind another:
 * a browser draws nothing there, so a page opened in a new tab would run out of time before its map had
 * any. Answers with what calls it off.
 */
export function afterSeenFor(page: Page, ms: number, done: () => void): () => void {
  let left = ms;
  let since = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    page.removeEventListener('visibilitychange', turned);
  };
  const run = () => {
    since = Date.now();
    timer = setTimeout(() => {
      stop();
      done();
    }, left);
  };
  const turned = () => {
    if (!page.hidden && timer === null) run();
    else if (page.hidden && timer !== null) {
      clearTimeout(timer);
      timer = null;
      left = Math.max(0, left - (Date.now() - since));
    }
  };
  page.addEventListener('visibilitychange', turned);
  if (!page.hidden) run();
  return stop;
}
