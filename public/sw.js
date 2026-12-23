// The browser's service worker: it opens the app when there is no network (#142; DESIGN.md §9).
//
// It only serves. What is kept, and when, is decided by the app once it holds the logbook
// (`src/platform/offlineCopy.web.ts`), so this file says nothing about any one version of the app and
// hardly ever changes. The two names below are that file's too, and its test keeps them the same.
//
// · The page is asked of the network first, so a new version is met on the next opening, as it was
//   before there was a service worker. The kept page answers when there is no network, when the
//   server fails, or when neither has answered in four seconds: a phone's signal at a harbour is
//   often there and carries nothing. (On a signal that always takes longer than that, the kept
//   version keeps opening until the first opening on a better one.)
// · A file whose address changes with its content is answered from what is kept, else from the
//   network: a kept one is never out of date.
// · The map's worker has no hash in its name, so it is asked for like the page. It works under the
//   policy it was answered with (`_headers`), and a kept one would go on under an old one.
// · Everything else passes by untouched: other origins (the map's tiles, Supabase), and any request
//   that is not a GET.
//
// Kept answers carry the headers they came with, cross-origin isolation included, without which the
// logbook could not open (`_headers`).
const APP_CACHE = 'ponor-app';
const KEPT_PAGE = '/kept-page';
const PATIENCE_MS = 4000;

// A new version of this file takes over at once. That is safe because it belongs to no version of
// the app: whatever tab is open, its files are found by their own addresses.
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(networkFirst(request, KEPT_PAGE));
  else if (/[0-9a-f]{32}/.test(pathname)) event.respondWith(keptFirst(request));
  else event.respondWith(networkFirst(request, request));
});

const patience = () =>
  new Promise((resolve) => {
    setTimeout(resolve, PATIENCE_MS);
  });

/** What is kept under `key`, if anything. A cache that cannot be read, or does not answer, is an empty one. */
async function kept(key) {
  const read = async () => {
    const cache = await caches.open(APP_CACHE);
    return cache.match(key, { ignoreVary: true });
  };
  return Promise.race([read().catch(() => undefined), patience()]);
}

async function keptFirst(request) {
  return (await kept(request)) ?? fetch(request);
}

/** The network's answer, unless it fails or is late and `key` is kept. The cache is not even read before that. */
async function networkFirst(request, key) {
  const fromNetwork = fetch(request);
  const inTime = await Promise.race([
    fromNetwork.then((answer) => (answer.status >= 500 ? undefined : answer), () => undefined),
    patience(),
  ]);
  return inTime ?? (await kept(key)) ?? fromNetwork;
}
