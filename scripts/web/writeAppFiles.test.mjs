import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { appFiles } from './writeAppFiles.mjs';

const HASH = '0123456789abcdef0123456789abcdef';

/** A small export: what Expo writes, what is copied from `public/`, and whatever a test adds. */
function anExport(more = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ponor-export-'));
  const files = {
    [`_expo/static/js/web/entry-${HASH}.js`]: 'the app',
    [`_expo/static/js/web/[id]-${HASH}.js`]: 'a page of the app',
    [`assets/npm/a-font/Regular.${HASH}.ttf`]: 'a font',
    '_expo/static/404.html': 'not found',
    'assets/404.html': 'not found',
    'maplibre-gl-worker.mjs': 'the map',
    'index.html': 'the page',
    'favicon.ico': 'an icon',
    'robots.txt': 'for crawlers',
    'mail/mark.png': 'for mails',
    'sw.js': 'the service worker',
    _headers: 'for the host',
    ...more,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

test('lists the bundles, the assets and the map worker, and nothing whose address can go stale', () => {
  assert.deepEqual(Object.keys(appFiles(anExport(), '6.1.0')).sort(), [
    `/_expo/static/js/web/[id]-${HASH}.js`,
    `/_expo/static/js/web/entry-${HASH}.js`,
    `/assets/npm/a-font/Regular.${HASH}.ttf`,
    '/maplibre-gl-worker.mjs?v=6.1.0',
  ]);
});

test('gives each file the hash of its bytes, as `fetch` wants it', () => {
  const expected = `sha256-${createHash('sha256').update('the app').digest('base64')}`;
  assert.equal(appFiles(anExport(), '6.1.0')[`/_expo/static/js/web/entry-${HASH}.js`], expected);
});

test('refuses an asset with no hash in its name', () => {
  assert.throws(() => appFiles(anExport({ 'assets/logo.png': 'a logo' }), '6.1.0'), /logo\.png has no hash/);
});

test('refuses an export that would answer a missing file with the app’s page', () => {
  for (const folder of ['_expo/static', 'assets']) {
    const dir = anExport();
    rmSync(join(dir, folder, '404.html'));
    assert.throws(() => appFiles(dir, '6.1.0'), /404\.html/);
  }
});

test('the command writes the list the app reads, with the map worker at the address the map asks for', () => {
  const dir = anExport();
  execFileSync(process.execPath, [join(import.meta.dirname, 'writeAppFiles.mjs'), dir]);
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../../node_modules/maplibre-gl/package.json'), 'utf8'));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'app-files.json'), 'utf8')), { files: appFiles(dir, version) });
  // `getVersion()` is MapLibre's own word for the same number.
  const map = readFileSync(join(import.meta.dirname, '../../src/components/DiveMap.web.tsx'), 'utf8');
  assert.ok(map.includes('setWorkerUrl(`/maplibre-gl-worker.mjs?v=${getVersion()}`)'));
});

test('refuses a folder that is not an export', () => {
  assert.throws(() => appFiles(mkdtempSync(join(tmpdir(), 'ponor-export-')), '6.1.0'), /not a web export/);
});
