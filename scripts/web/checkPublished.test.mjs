import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { NOBODYS, filesToCheck, problems } from './checkPublished.mjs';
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

test('gives a deployment that is still spreading three tries', async () => {
  const { check, paused } = published({ '/a.js': ['<!doctype html>', null, 'a'], '/b.wasm': ['b'] });
  assert.deepEqual(await check(), []);
  assert.equal(paused.length, 2);
  const fourth = published({ '/a.js': [null, null, null, 'a'], '/b.wasm': ['b'] });
  assert.deepEqual(await fourth.check(), [wrong('/a.js')]);
});

/** A small export on disk, listed as `writeAppFiles.mjs` lists one. */
function anExport() {
  const dir = mkdtempSync(join(tmpdir(), 'ponor-published-'));
  const files = { 'a.js': 'a', 'sw.js': 'the service worker', 'mail/Archivo.ttf': 'a font', 'mail/icon.png': 'a picture' };
  for (const [name, text] of Object.entries({ ...files, 'app-files.json': JSON.stringify({ files: { '/a.js': hashOf('a') } }) })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

test('asks for the listed files, for the two that lead to them, and for the mails’', () => {
  const dir = anExport();
  const files = filesToCheck(dir);
  assert.deepEqual(Object.keys(files).sort(), ['/a.js', '/app-files.json', '/mail/Archivo.ttf', '/mail/icon.png', '/sw.js']);
  assert.equal(files['/mail/Archivo.ttf'], hashOf('a font'));
  assert.equal(files['/app-files.json'], hashOf(readFileSync(join(dir, 'app-files.json'))));
});

test('the command fails the run that published a wrong file, and only then', async () => {
  const dir = anExport();
  const server = createServer((request, response) => {
    try {
      response.end(readFileSync(join(dir, request.url)));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const run = () =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [join(import.meta.dirname, 'checkPublished.mjs'), `http://127.0.0.1:${server.address().port}`, dir, '1']);
      let said = '';
      child.stdout.on('data', (text) => (said += text));
      child.on('close', (code) => resolve({ code, said }));
    });
  try {
    assert.deepEqual(await run(), { code: 0, said: 'All 5 files are the ones that were built.\n' });
    // A deployment that gives the app's page for a file it does not have.
    const honest = server.listeners('request')[0];
    server.removeAllListeners('request');
    server.on('request', (request, response) => (NOBODYS.includes(request.url) ? response.end('<!doctype html>') : honest(request, response)));
    const asIfTheyWere = NOBODYS.map((address) => `::error::${address} is no file of the app, and was answered as if it were one\n`).sort();
    assert.deepEqual(await run(), { code: 1, said: asIfTheyWere.join('') });
    const built = readFileSync(join(dir, 'mail/icon.png'));
    server.removeAllListeners('request');
    server.on('request', (request, response) =>
      request.url === '/mail/icon.png' ? response.end('another') : response.writeHead(request.url.includes('no-such') ? 404 : 200).end(request.url.includes('no-such') ? '' : readFileSync(join(dir, request.url))),
    );
    assert.notEqual(String(built), 'another');
    assert.deepEqual(await run(), { code: 1, said: `::error::${wrong('/mail/icon.png')}\n` });
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
