// Keeps ponor.app/app for the browser app before the website takes the rest of ponor.app (#181), or gives the
// root back. Run by the deploy alone (.github/workflows/website.yml), on `main`:
//
//   node scripts/keepApp.mjs          makes the routes that keep the app's addresses from the website
//   node scripts/keepApp.mjs --back   takes `ponor.app/*` away, and the root leads to the app again. For when
//                                     the website answers for the app; by hand it is one press at Cloudflare
//                                     (DESIGN.md §9)
//
// The website's Worker has `ponor.app/*` (wrangler.jsonc). A route without a Worker beats a wider one with
// one, and what it holds goes on to what is behind: the app, on Cloudflare Pages
// (https://developers.cloudflare.com/workers/configuration/routing/routes/). Wrangler cannot make such a
// route and leaves those it does not know alone, so they are made here, before the wide one goes up.
//
// `ponor.app/app` holds no address with anything after a `?`: that comes to the website, which sends it on
// (app/routes/toApp.ts).
import { pathToFileURL } from 'node:url';

const ZONE = 'ponor.app';
/** Kept for the app. */
export const APP = [`${ZONE}/app`, `${ZONE}/app/*`];
/** What gives the website the root. */
export const ROOT = `${ZONE}/*`;

/** What it did, one line each. It stops at anything it does not expect, and then nothing is put up. */
export async function keepApp({ ask, back = false }) {
  const zones = await ask('GET', `/zones?name=${ZONE}`);
  if (zones.length !== 1) throw new Error(`The token does not see ${ZONE}`);
  const routes = `/zones/${zones[0].id}/workers/routes`;
  const there = await ask('GET', routes);

  if (back) {
    const root = there.find(({ pattern }) => pattern === ROOT);
    if (root === undefined) return [`${ROOT} is not there: the root is the app’s`];
    await ask('DELETE', `${routes}/${root.id}`);
    return [`${ROOT} is taken away: the root is the app’s again`];
  }

  // A closer route than these would win over them.
  const taken = there.find(({ pattern, script }) => Boolean(script) && (APP.includes(pattern) || pattern.startsWith(`${ZONE}/app/`)));
  if (taken !== undefined) throw new Error(`${taken.pattern} has a Worker, and it is the app’s`);
  const missing = APP.filter((wanted) => !there.some(({ pattern }) => pattern === wanted));
  if (missing.length === 0) return [`${APP.join(' and ')} are there, without a Worker`];
  for (const pattern of missing) await ask('POST', routes, { pattern });
  const after = await ask('GET', routes);
  const lost = missing.find((wanted) => !after.some(({ pattern, script }) => pattern === wanted && !script));
  if (lost !== undefined) throw new Error(`${lost} was made and is not there`);
  return missing.map((pattern) => `${pattern} is made, without a Worker`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // What Cloudflare says of a refusal is told, the address asked with its ids is not.
  const ask = async (method, path, body) => {
    const answer = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const said = await answer.json().catch(() => null);
    if (said?.success !== true) throw new Error(`Cloudflare refused a ${method} (${answer.status}): ${(said?.errors ?? []).map(({ code, message }) => `${code} ${message}`).join('; ') || 'no reason given'}`);
    return said.result;
  };
  try {
    for (const line of await keepApp({ ask, back: process.argv.includes('--back') })) console.log(line);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
