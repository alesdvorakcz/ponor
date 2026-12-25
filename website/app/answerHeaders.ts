import { ORIGIN } from './address';

const OURS = new URL(ORIGIN).host;

/**
 * What every answer of the Worker carries, pages and what a click inside the website asks for alike
 * (`workers/app.ts`).
 *
 * - **Kept 10 minutes by Cloudflare**, a page that says a place is gone or was never there too, and up
 *   to a day longer while the catalogue does not answer. Never by a browser: a second visit would show
 *   an old page that nothing here could take back.
 * - **A page that went wrong is kept by nobody**, so *Try again* tries again.
 * - **Search engines are for ponor.app.** A preview has the same pages at another address.
 */
export function answerHeaders({ host, status }: { host: string; status: number }): Record<string, string> {
  const wentWrong = status >= 500;
  return {
    'Cloudflare-CDN-Cache-Control': wentWrong ? 'no-store' : 'public, max-age=600, stale-if-error=86400',
    'Cache-Control': wentWrong ? 'no-store' : 'public, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...(host === OURS ? {} : { 'X-Robots-Tag': 'noindex' }),
  };
}
