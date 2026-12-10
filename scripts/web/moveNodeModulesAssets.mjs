// Moves a web export's `assets/node_modules/` to `assets/npm/`, and the bundles' paths with it
// (#26). Run after every `expo export --platform web` (`npm run web:export`).
//
// Expo writes an asset that comes from a package where the package lives: wa-sqlite's database
// engine at `assets/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.<hash>.wasm`, the app's fonts
// under `assets/node_modules/@expo-google-fonts/…`. `wrangler pages deploy` never uploads a folder
// named `node_modules` (`**/node_modules` is on its own ignore list, not ours to change), and Pages
// answers a missing file with the app's index.html. So the first preview opened with no database:
// the browser was handed HTML where it asked for wasm. The bundles name each asset by its path, as
// a string ("/assets/node_modules/…"), so the folder and those strings move together.
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FROM = '/assets/node_modules/';
/**
 * **Never change this.** The rewrite changes the bundles' text but not their names, and
 * `public/_headers` serves `/_expo/static/*` as immutable for a year. That is safe only while the
 * rewrite is the same on every build, so a name always means one text. Change `TO` and a browser
 * that cached a bundle keeps the old paths under the same name: the first preview, built before
 * this script existed, stayed broken in a browser that had opened it until its cache was emptied.
 */
export const TO = '/assets/npm/';

/** The files whose text may name an asset: the bundles, their maps, the page and the styles. */
const TEXT = new Set(['.js', '.mjs', '.map', '.html', '.css', '.json']);

function* filesUnder(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* filesUnder(path);
    else yield path;
  }
}

/**
 * Moves `dir`'s `assets/node_modules` to `assets/npm` and rewrites every path to it. Answers how
 * many files' text changed. A second run finds nothing to move and changes nothing.
 */
export function moveNodeModulesAssets(dir) {
  const from = join(dir, 'assets', 'node_modules');
  const to = join(dir, 'assets', 'npm');
  if (existsSync(from)) {
    if (existsSync(to)) throw new Error(`${to} exists already; the export would be merged into it`);
    renameSync(from, to);
  }
  let rewritten = 0;
  for (const file of filesUnder(dir)) {
    if (!TEXT.has(extname(file))) continue;
    const text = readFileSync(file, 'utf8');
    if (!text.includes(FROM)) continue;
    writeFileSync(file, text.split(FROM).join(TO));
    rewritten += 1;
  }
  return rewritten;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? 'dist');
  const rewritten = moveNodeModulesAssets(dir);
  console.log(`Moved ${dir}/assets/node_modules to assets/npm; rewrote ${rewritten} file(s).`);
}
