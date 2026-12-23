// Lists the app's own files in a web export, each with its hash: `app-files.json` (#142). Run last in
// `npm run web:export`, once `moveNodeModulesAssets.mjs` has rewritten the bundles' text.
//
// A browser keeps these files to open the app without a network
// (`src/platform/offlineCopy.web.ts`), and the list is how it knows which: most of them are pages'
// own bundles that a first visit never asks for. The hash is what `fetch` checks a file against
// (`integrity`): anything else kept under a bundle's name would break the app for good.
//
// Only files whose address changes with their content are listed, so one that is kept never goes
// stale: Expo puts a hash in every name it writes, and the map's worker, which has none, is asked for
// with MapLibre's version (`DiveMap.web.tsx`). The page itself is not listed; it is always asked for.
// Nor is each folder's `404.html`, the answer for a file that is not there (`public/assets/404.html`).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_FILES = 'app-files.json';
const MAP_WORKER = 'maplibre-gl-worker.mjs';
const FOLDERS = ['_expo/static', 'assets'];
const NOT_FOUND = '404.html';

export function* filesUnder(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* filesUnder(path);
    else yield path;
  }
}

export const hashOf = (bytes) => `sha256-${createHash('sha256').update(bytes).digest('base64')}`;

/** Every file of the export in `dir` that the app needs, by its address: `{ '/path': 'sha256-…' }`. */
export function appFiles(dir, mapVersion) {
  const files = {};
  for (const folder of FOLDERS) {
    if (!existsSync(join(dir, folder))) throw new Error(`${dir} has no ${folder}: not a web export`);
    if (!existsSync(join(dir, folder, NOT_FOUND))) throw new Error(`${dir} has no ${folder}/${NOT_FOUND}, so a missing file would answer with the app's page`);
    for (const file of filesUnder(join(dir, folder))) {
      const address = `/${file.slice(dir.length + 1)}`;
      if (address === `/${folder}/${NOT_FOUND}`) continue;
      if (!/[0-9a-f]{32}/.test(address)) {
        throw new Error(`${address} has no hash in its name, so a browser that kept it would never see it change`);
      }
      files[address] = hashOf(readFileSync(file));
    }
  }
  files[`/${MAP_WORKER}?v=${mapVersion}`] = hashOf(readFileSync(join(dir, MAP_WORKER)));
  return files;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? 'dist');
  const map = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules', 'maplibre-gl', 'package.json');
  const files = appFiles(dir, JSON.parse(readFileSync(map, 'utf8')).version);
  writeFileSync(join(dir, APP_FILES), JSON.stringify({ files }));
  console.log(`Listed ${Object.keys(files).length} files in ${dir}/${APP_FILES}.`);
}
