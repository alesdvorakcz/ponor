import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { placeRoot } from './placeRoot.mjs';

const PUBLIC = join(import.meta.dirname, '../../public');

/** What `expo export` leaves in `dist/app`, with this repository's own files for the domain. */
function anExport() {
  const dist = mkdtempSync(join(tmpdir(), 'ponor-dist-'));
  mkdirSync(join(dist, 'app'));
  writeFileSync(join(dist, 'app/index.html'), 'the page');
  writeFileSync(join(dist, 'app/sw.js'), 'the service worker');
  for (const name of ['_headers', '_redirects', 'robots.txt']) writeFileSync(join(dist, 'app', name), readFileSync(join(PUBLIC, name)));
  return dist;
}

test('moves what the host reads at the domain’s root up there, and leaves the app whole', () => {
  const dist = anExport();
  placeRoot(dist);
  for (const name of ['_headers', '_redirects', 'robots.txt']) {
    assert.equal(readFileSync(join(dist, name), 'utf8'), readFileSync(join(PUBLIC, name), 'utf8'));
    assert.equal(existsSync(join(dist, 'app', name)), false);
  }
  assert.equal(readFileSync(join(dist, 'app/sw.js'), 'utf8'), 'the service worker');
});

test('leaves the app’s page at the root too, the one page Pages falls back to', () => {
  const dist = anExport();
  placeRoot(dist);
  assert.equal(readFileSync(join(dist, 'index.html'), 'utf8'), 'the page');
  assert.equal(readFileSync(join(dist, 'app/index.html'), 'utf8'), 'the page');
});

test('the headers are the app’s alone, but for none at the root', () => {
  const addresses = readFileSync(join(PUBLIC, '_headers'), 'utf8').split('\n').filter((line) => /^\S/.test(line) && !line.startsWith('#'));
  assert.ok(addresses.includes('/app/*'));
  assert.deepEqual(addresses.filter((address) => !address.startsWith('/app/')), []);
});
