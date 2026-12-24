import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { HEADERS, NOBODYS, PAGES, filesToCheck, problems } from './checkPublished.mjs';
import { hashOf } from './writeAppFiles.mjs';

const LISTED = { '/a.js': hashOf('a'), '/b.wasm': hashOf('b') };
const wrong = (address) => `${address} did not come back as the file that was built`;

/** A deployment that answers each address with the next of its texts, the last one for good; null is no answer. */
function published(answers, nobodys = []) {
  const paused = [];
  const ask = async (address) => {
    const texts = answers[address] ?? [404];
    const text = texts.length > 1 ? texts.shift() : texts[0];
    if (text === null) throw new TypeError('fetch failed');
    return text === 404 ? { status: 404, bytes: Buffer.from('not found') } : { status: 200, bytes: Buffer.from(text) };
  };
  return { check: () => problems({ files: LISTED, nobodys, ask, pause: async () => paused.push('pause') }), paused };
}

test('finds nothing wrong when every file is the one that was built, and a file nobody has is a 404', async () => {
  const { check, paused } = published({ '/a.js': ['a'], '/b.wasm': ['b'] }, NOBODYS);
  assert.deepEqual(await check(), []);
  assert.deepEqual(paused, []);
});

test('names a file that came back as the app’s page, or changed on its way, or not at all', async () => {
  assert.deepEqual(await published({ '/a.js': ['a'], '/b.wasm': ['<!doctype html>'] }).check(), [wrong('/b.wasm')]);
  assert.deepEqual(await published({ '/a.js': [null], '/b.wasm': ['b '] }).check(), [wrong('/a.js'), wrong('/b.wasm')]);
});

test('names a file nobody has that was answered with the app’s page', async () => {
  const found = await published({ '/a.js': ['a'], '/b.wasm': ['b'], '/none.js': ['<!doctype html>'] }, ['/none.js']).check();
  assert.deepEqual(found, ['/none.js is no file of the app, and was answered as if it were one']);
});

test('a file nobody has must be answered as missing, not merely not answered well', async () => {
  const ask = async () => ({ status: 503, bytes: Buffer.from('') });
  assert.equal((await problems({ files: {}, nobodys: ['/none.js'], ask, pause: async () => {} })).length, 1);
});

test('names a header an address has to carry and came without, or with another value', async () => {
  const answered = (headers) => async () => ({ status: 200, bytes: Buffer.from('a'), headers: new Headers(headers) });
  const headers = { '/app/': { 'Cross-Origin-Embedder-Policy': 'require-corp' } };
  const check = (sent) => problems({ files: {}, nobodys: [], headers, ask: answered(sent), pause: async () => {} });
  assert.deepEqual(await check({ 'cross-origin-embedder-policy': 'require-corp' }), []);
  const missing = ['/app/ came without its header Cross-Origin-Embedder-Policy: require-corp'];
  assert.deepEqual(await check({}), missing);
  assert.deepEqual(await check({ 'Cross-Origin-Embedder-Policy': 'unsafe-none' }), missing);
});

test('asks for the headers that `public/_headers` gives', () => {
  const given = readFileSync(join(import.meta.dirname, '../../public/_headers'), 'utf8');
  for (const headers of Object.values(HEADERS)) for (const [name, value] of Object.entries(headers)) assert.ok(given.includes(`\n  ${name}: ${value}\n`), name);
});

test('gives a deployment that is still spreading three tries', async () => {
  const { check, paused } = published({ '/a.js': ['<!doctype html>', null, 'a'], '/b.wasm': ['b'] });
  assert.deepEqual(await check(), []);
  assert.equal(paused.length, 2);
  const fourth = published({ '/a.js': [null, null, null, 'a'], '/b.wasm': ['b'] });
  assert.deepEqual(await fourth.check(), [wrong('/a.js')]);
});

/** A small published folder on disk, listed as `writeAppFiles.mjs` lists one. */
function aFolder() {
  const dir = mkdtempSync(join(tmpdir(), 'ponor-published-'));
  const files = {
    'robots.txt': 'for crawlers',
    'app/index.html': 'the page',
    'app/a.js': 'a',
    'app/sw.js': 'the service worker',
    'app/mail/Archivo.ttf': 'a font',
    'app/mail/icon.png': 'a picture',
    'app/app-files.json': JSON.stringify({ files: { '/app/a.js': hashOf('a') } }),
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

test('asks for the listed files, the two that lead to them, the mails’, the crawlers’, and the page where it must answer', () => {
  const dir = aFolder();
  const files = filesToCheck(dir);
  assert.deepEqual(
    Object.keys(files).sort(),
    [...PAGES, '/app/a.js', '/app/app-files.json', '/app/mail/Archivo.ttf', '/app/mail/icon.png', '/app/sw.js', '/robots.txt'].sort(),
  );
  assert.equal(files['/app/mail/Archivo.ttf'], hashOf('a font'));
  assert.equal(files['/app/app-files.json'], hashOf(readFileSync(join(dir, 'app/app-files.json'))));
  for (const address of PAGES) assert.equal(files[address], hashOf('the page'));
});

test('the command fails the run that published a wrong file, and only then', async () => {
  const dir = aFolder();
  /** What one deployment answers differently from a right one, by address. */
  let faults = {};
  let headers = HEADERS;
  const server = createServer(({ url }, response) => {
    if (url === '/' && faults[url] === undefined) {
      response.writeHead(302, { Location: '/app/' }).end();
      return;
    }
    // The root has headers only by leading to the app, as `public/_headers` has it.
    for (const [name, value] of Object.entries((url !== '/' && headers[url]) || {})) response.setHeader(name, value);
    try {
      response.end(faults[url] ?? readFileSync(join(dir, PAGES.includes(url) ? 'app/index.html' : url)));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const run = (withFaults = {}) => {
    faults = withFaults;
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [join(import.meta.dirname, 'checkPublished.mjs'), `http://127.0.0.1:${server.address().port}`, dir, '1']);
      let said = '';
      child.stdout.on('data', (text) => (said += text));
      child.on('close', (code) => resolve({ code, said }));
    });
  };
  try {
    assert.deepEqual(await run(), { code: 0, said: 'All 9 addresses answer with what was built.\n' });
    // A deployment that gives the app's page for a file it does not have.
    const asIfTheyWere = NOBODYS.map((address) => `::error::${address} is no file of the app, and was answered as if it were one\n`).sort();
    assert.deepEqual(await run(Object.fromEntries(NOBODYS.map((address) => [address, 'the page']))), { code: 1, said: asIfTheyWere.join('') });
    assert.deepEqual(await run({ '/app/mail/icon.png': 'another' }), { code: 1, said: `::error::${wrong('/app/mail/icon.png')}\n` });
    // One whose root leads nowhere and answers with the page's own copy there, which has every byte right and
    // opens blank; one with another page there; and one with no page for the app's own addresses.
    const bareRoot = Object.entries(HEADERS['/']).map(([name, value]) => `::error::/ came without its header ${name}: ${value}\n`).sort();
    assert.deepEqual(await run({ '/': 'the page' }), { code: 1, said: bareRoot.join('') });
    assert.deepEqual(await run({ '/': 'another page' }), { code: 1, said: [...bareRoot, `::error::${wrong('/')}\n`].join('') });
    assert.deepEqual(await run({ '/app/any/address': 'not found' }), { code: 1, said: `::error::${wrong('/app/any/address')}\n` });
    // One that has every file and none of the headers the app cannot open without.
    headers = {};
    const without = Object.entries(HEADERS).flatMap(([address, names]) => Object.entries(names).map(([name, value]) => `::error::${address} came without its header ${name}: ${value}\n`));
    assert.deepEqual(await run(), { code: 1, said: without.sort().join('') });
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
