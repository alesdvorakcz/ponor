import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { moveNodeModulesAssets } from './moveNodeModulesAssets.mjs';

/** A small export: one asset under node_modules, a bundle naming it, and a file that does not. */
function anExport() {
  const dir = mkdtempSync(join(tmpdir(), 'ponor-export-'));
  mkdirSync(join(dir, 'assets/node_modules/expo-sqlite/web/wa-sqlite'), { recursive: true });
  writeFileSync(join(dir, 'assets/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.abc.wasm'), 'WASM');
  mkdirSync(join(dir, '_expo/static/js/web'), { recursive: true });
  writeFileSync(
    join(dir, '_expo/static/js/web/worker-1.js'),
    'i.exports="/app/assets/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.abc.wasm";a="/app/assets/node_modules/x"',
  );
  writeFileSync(join(dir, 'index.html'), '<script src="/app/_expo/static/js/web/worker-1.js"></script>');
  writeFileSync(join(dir, 'assets/logo.png'), '/assets/node_modules/ in a binary is left alone');
  return dir;
}

test('moves the folder out of node_modules and rewrites the bundles that name it', () => {
  const dir = anExport();
  assert.equal(moveNodeModulesAssets(dir), 1);
  assert.equal(existsSync(join(dir, 'assets/node_modules')), false);
  assert.equal(readFileSync(join(dir, 'assets/npm/expo-sqlite/web/wa-sqlite/wa-sqlite.abc.wasm'), 'utf8'), 'WASM');
  assert.equal(
    readFileSync(join(dir, '_expo/static/js/web/worker-1.js'), 'utf8'),
    'i.exports="/app/assets/npm/expo-sqlite/web/wa-sqlite/wa-sqlite.abc.wasm";a="/app/assets/npm/x"',
  );
  assert.equal(readFileSync(join(dir, 'assets/logo.png'), 'utf8'), '/assets/node_modules/ in a binary is left alone');
});

test('a second run changes nothing', () => {
  const dir = anExport();
  moveNodeModulesAssets(dir);
  assert.equal(moveNodeModulesAssets(dir), 0);
  assert.equal(existsSync(join(dir, 'assets/npm/expo-sqlite/web/wa-sqlite/wa-sqlite.abc.wasm')), true);
});

test('refuses to merge into an assets/npm that is already there', () => {
  const dir = anExport();
  mkdirSync(join(dir, 'assets/npm'));
  assert.throws(() => moveNodeModulesAssets(dir), /exists already/);
});
