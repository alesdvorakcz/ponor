/** What tells Cloudflare how long to keep an answer. */
export const KEPT = 'Cloudflare-CDN-Cache-Control';

/**
 * What every answer of the Worker carries, pages and what a click inside the website asks for alike
 * (`workers/app.ts`).
 *
 * - **Kept 10 minutes by Cloudflare**, a page that says a place is gone or was never there too, and up
 *   to a day longer while the catalogue does not answer. Never by a browser: a second visit would show
 *   an old page that nothing here could take back.
 * - **A page that went wrong is kept by nobody**, so *Try again* tries again.
 * - **A page may ask to be kept for less** (`KEPT`): the search does, for *Privacy* says how long.
 * - **Search engines are for ponor.app.** A preview has the same pages at another address, and is told
 *   that it is one where it is put up (`.github/workflows/website.yml`). The address asked does not say
 *   it: Cloudflare keeps one page for every address a Worker answers at, so a visit to a second one
 *   would leave `noindex` on the page ponor.app hands to a search engine.
 */
export function answerHeaders({ preview, status }: { preview: boolean; status: number }): Record<string, string> {
  const wentWrong = status >= 500;
  return {
    [KEPT]: wentWrong ? 'no-store' : 'public, max-age=600, stale-if-error=86400',
    'Cache-Control': wentWrong ? 'no-store' : 'public, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...(preview ? { 'X-Robots-Tag': 'noindex' } : {}),
  };
}
