// Serves a web export the way Cloudflare Pages will (#26): the headers in `public/_headers`, and
// `index.html` for any path that is not a file, as the single-page app needs. Usage:
//
//   npx expo export -p web && node scripts/web/serve.mjs [dir=dist] [port=8090]
//
// The headers are the point. Without cross-origin isolation wa-sqlite cannot open the logbook, and
// `expo start --web` does not send them, so this is how the browser build is run and checked on a
// laptop. Dependency-free on purpose. It reads only what `_headers` uses here: a path, or a path
// ending in `*`, then indented `Name: value` lines; a later rule adds to an earlier one, as on
// Cloudflare.
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 8090);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

/** `_headers` as a list of rules, each a path pattern and the headers it sets. */
function readRules(file) {
  const rules = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), headers: [] });
      continue;
    }
    const colon = line.indexOf(':');
    rules.at(-1)?.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return rules;
}

const matches = (pattern, path) => (pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern);

const rules = readRules(join(root, '_headers'));

/**
 * The file a path names, or `index.html` when it names none; null for a path that is not one, or
 * that leads out of `root` (`/%2e%2e/…`), which is refused rather than served.
 */
function fileFor(path) {
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const candidate = resolve(root, `.${decoded}`);
  const inside = relative(root, candidate);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return null;
  try {
    if (statSync(candidate).isFile()) return candidate;
  } catch {
    // Not a file: the app's own route.
  }
  return join(root, 'index.html');
}

createServer((request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  const file = fileFor(path);
  if (file === null) {
    response.writeHead(400).end();
    return;
  }
  for (const rule of rules) {
    if (matches(rule.pattern, path)) for (const [name, value] of rule.headers) response.setHeader(name, value);
  }
  response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
  response.end(readFileSync(file));
  // This machine only: it serves a build with the owner's Supabase address in it.
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving ${root} at http://localhost:${port}`);
});
