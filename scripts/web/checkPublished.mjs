// Asks a deployment for every file of the app and checks that each one is that file (#26, #142).
// Usage: node scripts/web/checkPublished.mjs <url> [dir=dist] [pause=5000]
//
// An upload that left a file out looks published until someone needs that file: the first preview had no
// database, because wrangler skips `node_modules`. And a browser that keeps the app to open it without a
// network takes only files whose hash is the listed one (`app-files.json`), so a file changed on its way
// would switch that off without a word. Both show here, in the run that published them.
//
// It asks the deployment itself (`*.pages.dev`). What Cloudflare's own settings for ponor.app might do to
// a file on its way there is not seen here.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_FILES, filesUnder, hashOf } from './writeAppFiles.mjs';

/** Files nobody has: each must be a 404, never the app's page (`public/assets/404.html` says why). */
export const NOBODYS = ['/_expo/static/js/web/no-such-file.js', '/assets/no-such-file.ttf'];
const AT_ONCE = 8;
const TRIES = 3;

/** Every published file worth asking for, by its address and hash: the app's, and what no list has. */
export function filesToCheck(dir) {
  const { files } = JSON.parse(readFileSync(join(dir, APP_FILES), 'utf8'));
  // The two that lead to the rest have no hash in the list, being asked for anew every time.
  const others = [join(dir, 'sw.js'), join(dir, APP_FILES)];
  // The auth mails' pictures and fonts, which a mail program asks for (`public/_headers`).
  if (existsSync(join(dir, 'mail'))) others.push(...filesUnder(join(dir, 'mail')));
  for (const file of others) files[`/${file.slice(dir.length + 1)}`] = hashOf(readFileSync(file));
  return files;
}

/**
 * What is wrong with a deployment, one line each: an address of `files` whose bytes are not the ones
 * listed, and one of `nobodys` that is answered at all. `ask` gives an address's status and bytes. A
 * deployment takes some seconds to reach all of Cloudflare's edge, so each is asked up to three times,
 * with `pause` in between.
 */
export async function problems({ files, nobodys = NOBODYS, ask, pause }) {
  const waiting = [
    ...Object.entries(files).map(([address, hash]) => ({
      address,
      isRight: ({ bytes }) => hashOf(bytes) === hash,
      problem: `${address} did not come back as the file that was built`,
    })),
    ...nobodys.map((address) => ({
      address,
      isRight: ({ status }) => status === 404,
      problem: `${address} is no file of the app, and was answered as if it were one`,
    })),
  ];
  const found = [];
  const work = async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      const { address, isRight, problem } = next;
      let right = false;
      for (let attempt = 1; !right && attempt <= TRIES; attempt += 1) {
        if (attempt > 1) await pause();
        right = await ask(address).then(isRight, () => false);
      }
      if (!right) found.push(problem);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return found.sort();
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [url, dir = 'dist', pause = '5000'] = process.argv.slice(2);
  const files = filesToCheck(dir.replace(/\/$/, ''));
  const ask = async (address) => {
    const response = await fetch(new URL(address, url));
    return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
  };
  const found = await problems({ files, ask, pause: () => new Promise((done) => setTimeout(done, Number(pause))) });
  for (const problem of found) console.log(`::error::${problem}`);
  if (found.length === 0) console.log(`All ${Object.keys(files).length} files are the ones that were built.`);
  process.exitCode = found.length === 0 ? 0 : 1;
}
