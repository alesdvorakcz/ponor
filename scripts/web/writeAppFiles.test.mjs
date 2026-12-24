import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { appFiles, writeAppFiles } from './writeAppFiles.mjs';

const HASH = '0123456789abcdef0123456789abcdef';

/** A small published folder: what Expo writes, what is copied from `public/`, and whatever a test adds. */
function anExport(more = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ponor-export-'));
  const files = {
    [`app/_expo/static/js/web/entry-${HASH}.js`]: 'the app',
    [`app/_expo/static/js/web/[id]-${HASH}.js`]: 'a page of the app',
    [`app/assets/npm/a-font/Regular.${HASH}.ttf`]: 'a font',
    'app/_expo/static/404.html': 'not found',
    'app/assets/404.html': 'not found',
    'app/maplibre-gl-worker.mjs': 'the map',
    'app/index.html': 'the page',
    'index.html': 'the page',
    'app/favicon.ico': 'an icon',
    'robots.txt': 'for crawlers',
    'app/mail/mark.png': 'for mails',
    'app/sw.js': 'the service worker',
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
    `/app/_expo/static/js/web/[id]-${HASH}.js`,
    `/app/_expo/static/js/web/entry-${HASH}.js`,
    `/app/assets/npm/a-font/Regular.${HASH}.ttf`,
    '/app/maplibre-gl-worker.mjs?v=6.1.0',
  ]);
});

test('gives each file the hash of its bytes, as `fetch` wants it', () => {
  const expected = `sha256-${createHash('sha256').update('the app').digest('base64')}`;
  assert.equal(appFiles(anExport(), '6.1.0')[`/app/_expo/static/js/web/entry-${HASH}.js`], expected);
});

test('refuses an asset with no hash in its name', () => {
  assert.throws(() => appFiles(anExport({ 'app/assets/logo.png': 'a logo' }), '6.1.0'), /logo\.png has no hash/);
});

test('refuses an export that would answer a missing file with the app’s page', () => {
  for (const folder of ['app/_expo/static', 'app/assets']) {
    const dir = anExport();
    rmSync(join(dir, folder, '404.html'));
    assert.throws(() => appFiles(dir, '6.1.0'), /404\.html/);
  }
});

test('writes the list the app reads, with the map worker at the address the map asks for', () => {
  const dir = anExport();
  assert.equal(writeAppFiles(dir), 4);
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../../node_modules/maplibre-gl/package.json'), 'utf8'));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'app/app-files.json'), 'utf8')), { files: appFiles(dir, version) });
  // `getVersion()` is MapLibre's own word for the same number.
  const map = readFileSync(join(import.meta.dirname, '../../src/components/DiveMap.web.tsx'), 'utf8');
  assert.ok(map.includes('setWorkerUrl(`${webBase()}/maplibre-gl-worker.mjs?v=${getVersion()}`)'));
});

test('refuses a folder that is not an export', () => {
  assert.throws(() => appFiles(mkdtempSync(join(tmpdir(), 'ponor-export-')), '6.1.0'), /not a web export/);
});
