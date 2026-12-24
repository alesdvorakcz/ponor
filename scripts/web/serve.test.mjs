import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';

/**
 * The published folder's own rules (`public/_headers`, `public/_redirects`), asked through the local
 * server. Cloudflare's own local server (`wrangler pages dev`) gave the same answers to the same
 * addresses when the rules were written (#229).
 */
const PUBLIC = join(import.meta.dirname, '../../public');
const dist = mkdtempSync(join(tmpdir(), 'ponor-dist-'));
let server;
let origin;

before(async () => {
  const files = {
    _headers: readFileSync(join(PUBLIC, '_headers')),
    _redirects: readFileSync(join(PUBLIC, '_redirects')),
    'robots.txt': 'for crawlers',
    'index.html': 'the page',
    'app/index.html': 'the page',
    'app/sw.js': 'the service worker',
    'app/app-files.json': '{}',
    'app/mail/icon.png': 'an icon',
    'app/_expo/static/js/web/entry-1.js': 'the app',
    'app/_expo/static/404.html': 'not found',
    'app/assets/404.html': 'not found',
  };
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, name)), { recursive: true });
    writeFileSync(join(dist, name), bytes);
  }
  server = spawn(process.execPath, [join(import.meta.dirname, 'serve.mjs'), dist, '0']);
  origin = await new Promise((resolve, reject) => {
    server.stdout.on('data', (said) => resolve(/http:\/\/localhost:\d+/.exec(said)[0]));
    server.on('exit', () => reject(new Error('the server did not start')));
  });
});

after(() => {
  server.kill();
  rmSync(dist, { recursive: true, force: true });
});

async function ask(address) {
  const response = await fetch(origin + address, { redirect: 'manual' });
  const { status, headers } = response;
  return { status, to: headers.get('location'), body: await response.text(), headers };
}

test('sends every address outside the app to the same one in it, its query kept, and never for good', async () => {
  const moved = {
    '/': '/app/',
    '/?code=abc&lang=cs': '/app/?code=abc&lang=cs',
    '/app': '/app/',
    '/app?code=abc': '/app/?code=abc',
    '/admin': '/app/admin',
    '/mail/icon.png': '/app/mail/icon.png',
    '/apple': '/app/apple',
  };
  for (const [from, to] of Object.entries(moved)) {
    const { status, to: location } = await ask(from);
    assert.deepEqual([from, status, location], [from, 302, to]);
  }
});

test('answers the app’s page at any of the app’s addresses, isolated', async () => {
  for (const address of ['/app/', '/app/admin', '/app/dive/1?x=1']) {
    const { status, body, headers } = await ask(address);
    assert.deepEqual([address, status, body], [address, 200, 'the page']);
    assert.equal(headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(headers.get('cross-origin-embedder-policy'), 'require-corp');
  }
});

test('answers a file as itself, and a missing one with a 404 that nothing stores', async () => {
  const bundle = await ask('/app/_expo/static/js/web/entry-1.js');
  assert.deepEqual([bundle.status, bundle.body], [200, 'the app']);
  assert.match(bundle.headers.get('cache-control'), /immutable/);
  for (const missing of ['/app/_expo/static/js/web/none.js', '/app/assets/none.ttf']) {
    const { status, headers } = await ask(missing);
    assert.deepEqual([missing, status, headers.get('cache-control')], [missing, 404, 'no-store']);
  }
});

test('lets the service worker answer for /app without its slash, and asks for it anew', async () => {
  const { headers } = await ask('/app/sw.js');
  assert.equal(headers.get('service-worker-allowed'), '/app');
  assert.equal(headers.get('cache-control'), 'no-cache');
});

test('leaves the crawlers’ file at the root, with none of the app’s headers', async () => {
  const { status, body, headers } = await ask('/robots.txt');
  assert.deepEqual([status, body], [200, 'for crawlers']);
  assert.equal(headers.get('cross-origin-embedder-policy'), null);
});
