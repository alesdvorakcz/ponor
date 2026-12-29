/**
 * **The app's own files, kept in the browser so it opens without a network** (#142; DESIGN.md §9).
 * Web only, with no twin: a phone has the app installed.
 *
 * The logbook has always been in the browser; what a reload without a network lacked was the page
 * and the bundles that open it. They are kept in one cache, and `public/sw.js`, the service worker,
 * serves them from it. Everything about *which* files and *when* is here, in the app, because only
 * the app knows that it has opened the logbook, and two rules hang on that:
 *
 * · **A version keeps itself.** What is put by is the version that is running and has the logbook
 *   open, once all of its files are there: the page goes in last. So the kept page never names a
 *   bundle that is missing, and a deploy that lands meanwhile is left to the next opening.
 * · **An older version is not kept once a newer one has changed the logbook's tables**, which it
 *   would read wrongly. So a version that is about to migrate lets go of another's page first
 *   (`letGoOfAnotherVersion`), and until its own files are in, there is nothing to open offline: a
 *   browser's own "no connection" page, as before. A version that changes no table leaves the other's
 *   page until its own can take its place. This is only what is *kept*: an older version can still be
 *   met in a tab that was open all along, or in the browser's own history, and `db/client.web.ts`
 *   turns that one away from tables newer than itself.
 *
 * Nothing of the diver's is ever kept here, only files anyone may download, and nothing is said on
 * screen: keeping can fail at any point, and the next opening takes it up from there.
 */

import { webBase } from './webBase';
import { withTimeout } from './withTimeout';

/**
 * The cache's name, and the name the page has in it, in the app's own folder. `public/sw.js` has the
 * same two, and stands in that folder; a test compares them.
 */
export const APP_CACHE = 'ponor-app';
export const KEPT_PAGE = 'kept-page';
/** Every file of this build and its hash, written by `scripts/web/writeAppFiles.mjs`. */
const APP_FILES = 'app-files.json';

/** The whole address of a file in the app's own folder; of the app's page, for no name. */
const inTheApp = (name: string) => `${location.origin}${webBase()}/${name}`;

/** How long the logbook waits for the kept page to be let go of. A cache that hangs must not keep it shut. */
const LET_GO_MS = 4000;

/** The bundles and styles a page starts the app with. Their names carry hashes, so they name the version too. */
function startOf(page: string): string[] {
  return [...page.matchAll(/\s(?:src|href)="([^"]*\/_expo\/[^"]+)"/g)].map((match) => match[1]!);
}

/** Whether `page` starts the version that is running in this tab. */
function isThisVersion(page: string): boolean {
  const running = new Set(
    Array.from(document.querySelectorAll('script[src], link[href]'), (tag) => tag.getAttribute('src') ?? tag.getAttribute('href')),
  );
  const start = startOf(page);
  return start.length > 0 && start.every((file) => running.has(file));
}

/** Lets go of a page that starts another version. Awaited before the logbook's tables are changed. */
export async function letGoOfAnotherVersion(): Promise<void> {
  const letGo = async () => {
    const cache = await caches.open(APP_CACHE);
    const page = await cache.match(inTheApp(KEPT_PAGE));
    if (page !== undefined && !isThisVersion(await page.text())) await cache.delete(inTheApp(KEPT_PAGE));
  };
  // No cache in this browser, or one that will not open or answer: the migration does not wait on it.
  // Were that other page served after all, `db/client.web.ts` would turn it away.
  await withTimeout(letGo(), LET_GO_MS).catch(() => undefined);
}

/** Puts by the running version's files, and drops another's. Called once the logbook is open. */
export async function keepThisVersion(): Promise<void> {
  // A development server has neither the file list nor bundles whose names change with their content.
  if (__DEV__) return;
  try {
    // The scope is the folder with no slash after it, so that `ponor.app/app`, as it is typed, opens
    // without a network too. It is more than a worker is given by itself: `public/_headers` allows it.
    await navigator.serviceWorker.register(`${webBase()}/sw.js`, { scope: webBase() || '/' });
    const [page, list] = await Promise.all([
      fetch(inTheApp(''), { cache: 'no-store' }),
      fetch(inTheApp(APP_FILES), { cache: 'no-store' }),
    ]);
    const { files } = (await list.json()) as { files: Record<string, string> };
    const text = await page.clone().text();
    if (!isThisVersion(text) || !startOf(text).every((file) => file in files)) return;

    const cache = await caches.open(APP_CACHE);
    const wanted = new Map(Object.entries(files).map(([path, hash]) => [new URL(path, location.origin).href, hash]));
    const kept = new Set((await cache.keys()).map((request) => request.url));
    const pageUrl = inTheApp(KEPT_PAGE);
    const others = [...kept].filter((url) => !wanted.has(url) && url !== pageUrl);
    const dropOthers = () => Promise.all(others.splice(0).map((url) => cache.delete(url)));
    // With no page to start them, another version's files only take the room this one's may need. What the
    // app kept when it stood at the root (#229) is among them: its page has another address and starts
    // nothing here, so a first opening that is cut short leaves nothing to open without a network.
    if (!kept.has(pageUrl)) await dropOthers();
    await Promise.all(
      [...wanted].map(async ([url, integrity]) => {
        if (kept.has(url)) return;
        // `no-cache`: the browser's own copy of the file is used, but only after asking the server
        // whether it is still the file. `integrity` fails anything that is not, whoever sent it.
        await cache.put(url, await fetch(url, { cache: 'no-cache', integrity }));
      }),
    );
    await cache.put(pageUrl, page);
    await dropOthers();
  } catch {
    // No network, no room, or a browser without service workers. The next opening tries again, and
    // finds the files that did arrive.
  }
}
