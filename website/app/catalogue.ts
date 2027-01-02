/** Where the catalogue is and the publishable key, which opens what a guest may read and nothing else. */
export interface CatalogueEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

const LONGEST_WAIT_MS = 8_000;
/** For what a page can do without: it is shown without that rather than late. */
export const SHORT_WAIT_MS = 2_000;

/**
 * The catalogue gave no answer that can be shown: asleep, slow, broken, or answering something else.
 * The page says so and is not kept. The message names the function and what happened, and never the
 * address or the key, because it is written to a log.
 */
export class CatalogueUnavailable extends Error {
  override name = 'CatalogueUnavailable';
}

/**
 * One question to one of the website's functions (`supabase/migrations/20260902091500_website.sql`), as
 * supabase-js would ask it. The client itself is not here: it is ten times this website's own code, and
 * an answer without a session is all a public page needs.
 */
export async function askCatalogue(env: CatalogueEnv, fn: string, args: object, longest = LONGEST_WAIT_MS): Promise<unknown> {
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), longest);
  try {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: waiting.signal,
    });
    if (!response.ok) throw new CatalogueUnavailable(`${fn} answered ${response.status}`);
    // Inside the wait: an answer can stop half way as well.
    return (await response.json()) as unknown;
  } catch (error) {
    if (error instanceof CatalogueUnavailable) throw error;
    // The error itself can hold the address, so only its kind is passed on.
    const what = waiting.signal.aborted ? `took over ${longest / 1000} s` : error instanceof Error ? error.name : 'failed';
    throw new CatalogueUnavailable(`${fn}: ${what}`);
  } finally {
    clearTimeout(timer);
  }
}
