import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const SOURCE = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8');
const ORIGIN = 'https://ponor.app';

/**
 * `public/sw.js` run in a context of its own: `kept` is what the app has put by, by address,
 * `network` answers what is asked of it, and `late` makes the waits run out, after anything that
 * answers at once. `waits` is how long each of them is.
 */
function aServiceWorker({ kept = {}, network, brokenCache = false, silentCache = false, late = false }) {
  const listeners = {};
  const did = [];
  const waits = [];
  const self = {
    location: { origin: ORIGIN, pathname: '/app/sw.js', href: `${ORIGIN}/app/sw.js` },
    addEventListener: (name, listener) => (listeners[name] = listener),
    skipWaiting: () => did.push('skipWaiting'),
    clients: { claim: async () => did.push('claim') },
  };
  const caches = {
    open: async (name) => {
      if (brokenCache) throw new Error('no caches here');
      if (silentCache) return never();
      assert.equal(name, 'ponor-app');
      return {
        // Without `ignoreVary` a kept answer that came with a `Vary` header is not found by every request.
        match: async (key, options) => (options?.ignoreVary === true ? kept[(typeof key === 'string' ? key : key.url).slice(ORIGIN.length)] : undefined),
      };
    },
  };
  const setTimeout = (resolve, ms) => {
    waits.push(ms);
    if (late) globalThis.setTimeout(resolve, 5);
  };
  vm.runInNewContext(SOURCE, { self, caches, fetch: network, setTimeout, URL });
  const ask = (path, { mode = 'cors', method = 'GET', origin = ORIGIN } = {}) => {
    let answer = 'left to the browser';
    listeners.fetch({
      request: { url: origin + path, mode, method },
      respondWith: (response) => (answer = response),
    });
    return answer;
  };
  return { ask, did, listeners, waits };
}

const aPage = { mode: 'navigate' };
const FONT = '/app/assets/npm/a-font/Regular.0123456789abcdef0123456789abcdef.ttf';
const offline = async () => {
  throw new TypeError('Failed to fetch');
};
const never = () => new Promise(() => {});

test('opens the page from the network when there is one, whatever is kept', async () => {
  const fresh = { status: 200, from: 'network' };
  const { ask } = aServiceWorker({ kept: { '/app/kept-page': { from: 'kept' } }, network: async () => fresh });
  assert.equal(await ask('/app/dive/1', aPage), fresh);
});

test('opens the kept page at any address when there is no network', async () => {
  const page = { from: 'kept' };
  const { ask } = aServiceWorker({ kept: { '/app/kept-page': page }, network: offline });
  assert.equal(await ask('/app/', aPage), page);
  // As the address is said and typed. The host leads it to `/app/`, and without a network nobody does.
  assert.equal(await ask('/app', aPage), page);
  assert.equal(await ask('/app/dive/1', aPage), page);
});

test('opens the kept page when the server fails, and shows any other answer as it is', async () => {
  const page = { from: 'kept' };
  const answers = [{ status: 500 }, { status: 503 }, { status: 403 }, { status: 0, type: 'opaqueredirect' }];
  const { ask } = aServiceWorker({ kept: { '/app/kept-page': page }, network: async () => answers.shift() });
  assert.equal(await ask('/app/', aPage), page);
  assert.equal(await ask('/app/', aPage), page);
  assert.equal((await ask('/app/', aPage)).status, 403);
  assert.equal((await ask('/app/', aPage)).type, 'opaqueredirect');
});

test('stops waiting for a network that does not answer', async () => {
  const page = { from: 'kept' };
  const { ask, waits } = aServiceWorker({ kept: { '/app/kept-page': page }, network: never, late: true });
  assert.equal(await ask('/app/', aPage), page);
  // Four seconds: a slow answer is still the newer version, a silent one should not cost a minute.
  assert.deepEqual([...new Set(waits)], [4000]);
});

test('a cache that never answers holds nothing up while there is a network', async () => {
  const fresh = { status: 200, from: 'network' };
  assert.equal(await aServiceWorker({ silentCache: true, network: async () => fresh }).ask('/app/', aPage), fresh);
  assert.equal(await aServiceWorker({ silentCache: true, network: async () => fresh, late: true }).ask(FONT), fresh);
});

test('asks the network for the map’s worker, whose policy came with it, and has the kept one without', async () => {
  const worker = '/app/maplibre-gl-worker.mjs?v=6.1.0';
  const fresh = { status: 200, from: 'network' };
  assert.equal(await aServiceWorker({ kept: { [worker]: { from: 'kept' } }, network: async () => fresh }).ask(worker), fresh);
  assert.deepEqual(await aServiceWorker({ kept: { [worker]: { from: 'kept' } }, network: offline }).ask(worker), { from: 'kept' });
});

test('with nothing kept, a page is the network’s, its failure included', async () => {
  const { ask } = aServiceWorker({ network: async () => ({ status: 503 }), late: true });
  assert.equal((await ask('/app/', aPage)).status, 503);
  await assert.rejects(aServiceWorker({ network: offline }).ask('/app/', aPage), /Failed to fetch/);
});

test('answers a kept file without the network, and asks the network for any other', async () => {
  const font = { from: 'kept' };
  const asked = [];
  const network = async ({ url }) => {
    asked.push(url);
    return { from: 'network' };
  };
  const { ask } = aServiceWorker({ kept: { [FONT]: font }, network });
  assert.equal(await ask(FONT), font);
  assert.deepEqual(asked, []);
  assert.deepEqual(await ask('/app/app-files.json'), { from: 'network' });
  assert.deepEqual(asked, [`${ORIGIN}/app/app-files.json`]);
});

test('the kept page is not an answer to the app asking for the page itself', async () => {
  const { ask } = aServiceWorker({ kept: { '/app/kept-page': { from: 'kept' } }, network: async () => ({ from: 'network' }) });
  assert.deepEqual(await ask('/app/'), { from: 'network' });
});

test('a cache that cannot be read leaves everything to the network', async () => {
  const { ask } = aServiceWorker({ brokenCache: true, network: async () => ({ status: 200, from: 'network' }) });
  assert.equal((await ask('/app/', aPage)).from, 'network');
  assert.equal((await ask(FONT)).from, 'network');
});

test('leaves the rest of the domain to the browser: its scope, `/app`, is also how other addresses begin', () => {
  const { ask } = aServiceWorker({ kept: { '/app/kept-page': { from: 'kept' } }, network: offline });
  for (const address of ['/', '/apple', '/dive-sites']) assert.equal(ask(address, aPage), 'left to the browser');
});

test('leaves other origins and other methods to the browser', () => {
  const { ask } = aServiceWorker({ network: offline });
  assert.equal(ask('/planet', { origin: 'https://tiles.openfreemap.org' }), 'left to the browser');
  assert.equal(ask('/app/', { method: 'POST' }), 'left to the browser');
});

test('takes over from the one before it at once', async () => {
  const { did, listeners } = aServiceWorker({ network: offline });
  listeners.install({});
  await new Promise((resolve) => listeners.activate({ waitUntil: (work) => resolve(work) }));
  assert.deepEqual(did, ['skipWaiting', 'claim']);
});
