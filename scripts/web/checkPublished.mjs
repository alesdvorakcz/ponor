// Asks a deployment for every file of the app and checks that each one is that file (#26, #142).
// Usage: node scripts/web/checkPublished.mjs <url> [dir=dist] [pause=5000]
//
// An upload that left a file out looks published until someone needs that file: the first preview had no
// database, because wrangler skips `node_modules`. And a browser that keeps the app to open it without a
// network takes only files whose hash is the listed one (`app-files.json`), so a file changed on its way
// would switch that off without a word. And the app is at /app, one folder down, where nothing but this
// deployment's own rules answers an address of the app that names no file, and leads there from the root
// (#229; `public/_redirects`); and none of it opens a logbook without its headers. All of it shows here, in the run that published it.
//
// It asks the deployment itself (`*.pages.dev`). What Cloudflare's own settings for ponor.app might do to
// a file on its way there is not seen here.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_FILES, filesUnder, hashOf } from './writeAppFiles.mjs';

/** Files nobody has: each must be a 404, never the app's page (`public/assets/404.html` says why). */
export const NOBODYS = ['/app/_expo/static/js/web/no-such-file.js', '/app/assets/no-such-file.ttf'];
/** What has to answer with the app's page: the root, which leads to it, the app, and any address in it. */
export const PAGES = ['/', '/app/', '/app/any/address'];
/**
 * The headers without which the app opens no logbook (the isolation) or no longer opens without a network
 * (the worker's scope). Each address is under a rule of `_redirects` and one of `_headers` at once, and a
 * host that let the first win would publish every file right and the app dead. **The root has them only by
 * leading to the app**: the page's copy that stands there has every byte right and opens blank.
 */
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export const HEADERS = { '/': ISOLATED, '/app/': ISOLATED, '/app/any/address': ISOLATED, '/app/sw.js': { 'Service-Worker-Allowed': '/app' } };
const AT_ONCE = 8;
const TRIES = 3;

/** Everything published worth asking for, by its address and hash: the app's files, and what no list has. */
export function filesToCheck(dir) {
  const { files } = JSON.parse(readFileSync(join(dir, APP_FILES), 'utf8'));
  // The two that lead to the rest have no hash in the list, being asked for anew every time.
  const others = [join(dir, 'app/sw.js'), join(dir, APP_FILES)];
  // The auth mails' pictures and fonts, which a mail program asks for (`public/_headers`).
  others.push(...filesUnder(join(dir, 'app/mail')));
  // What a crawler asks for, the one file at the root that leads nowhere (`public/_redirects`).
  others.push(join(dir, 'robots.txt'));
  for (const file of others) files[`/${file.slice(dir.length + 1)}`] = hashOf(readFileSync(file));
  for (const address of PAGES) files[address] = hashOf(readFileSync(join(dir, 'app/index.html')));
  return files;
}

/**
 * What is wrong with a deployment, one line each: an address of `files` whose bytes are not the ones
 * listed, one of `nobodys` that is answered at all, and one that comes without a header `headers` gives
 * it. `ask` gives an address's status, bytes and headers. A deployment takes some seconds to reach all of
 * Cloudflare's edge, so each is asked up to three times, with `pause` in between.
 */
export async function problems({ files, nobodys = NOBODYS, headers = {}, ask, pause }) {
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
    ...Object.entries(headers).flatMap(([address, names]) =>
      Object.entries(names).map(([name, value]) => ({
        address,
        isRight: (answer) => answer.headers.get(name) === value,
        problem: `${address} came without its header ${name}: ${value}`,
      })),
    ),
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
    return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  };
  const found = await problems({ files, headers: HEADERS, ask, pause: () => new Promise((done) => setTimeout(done, Number(pause))) });
  for (const problem of found) console.log(`::error::${problem}`);
  if (found.length === 0) console.log(`All ${Object.keys(files).length} addresses answer with what was built.`);
  process.exitCode = found.length === 0 ? 0 : 1;
}
