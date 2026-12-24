// Serves a web export the way Cloudflare Pages will (#26): the rules in `public/_redirects` and the
// headers in `public/_headers`, and for a path that is not a file, the nearest `404.html` above it with
// a 404 that nothing stores, or, where there is none, the `index.html` at the top, as the single-page
// app needs. Usage:
//
//   npm run web:export && node scripts/web/serve.mjs [dir=dist] [port=8090]
//
// The app is then at http://localhost:8090/app/, and the address without `/app/` leads there (#229).
//
// The headers are the point. Without cross-origin isolation wa-sqlite cannot open the logbook, and
// `expo start --web` does not send them, so this is how the browser build is run and checked on a
// laptop. Dependency-free on purpose. It reads only what the two files use here. In `_headers`: a path,
// or a path ending in `*`, then indented `Name: value` lines; a later rule adds to an earlier one. In
// `_redirects`: a path or one ending in `*`, where it leads (`:splat` is what the `*` stood for) and a
// status; the first that fits is followed, 200 meaning that nobody is sent anywhere.
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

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

/** `_redirects` as a list of rules, in their order. */
function readRedirects(file) {
  const lines = readFileSync(file, 'utf8').split('\n').map((line) => line.trim());
  return lines
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split(/\s+/))
    .map(([from, to, status]) => ({ from, to, status: Number(status) }));
}

const matches = (pattern, path) => (pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern);

const rules = readRules(join(root, '_headers'));
const redirects = readRedirects(join(root, '_redirects'));

/** Where the first rule that fits `path` leads, and with what status; the path itself where none does. */
function redirected(path) {
  const rule = redirects.find(({ from }) => matches(from, path));
  if (rule === undefined) return { path, status: 200 };
  return { path: rule.to.replace(':splat', path.slice(rule.from.length - 1)), status: rule.status };
}

const isFile = (file) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/**
 * The file a path names, and whether it was there; null for a path that is not one, or that leads out
 * of `root` (`/%2e%2e/…`), which is refused rather than served.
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
  if (isFile(candidate)) return { file: candidate, status: 200 };
  for (let dir = dirname(candidate); dir.startsWith(root + sep); dir = dirname(dir)) {
    if (isFile(join(dir, '404.html'))) return { file: join(dir, '404.html'), status: 404 };
  }
  // The app's own route.
  return { file: join(root, 'index.html'), status: 200 };
}

const server = createServer((request, response) => {
  const { pathname: path, search } = new URL(request.url ?? '/', 'http://localhost');
  const to = redirected(path);
  if (to.status !== 200) {
    response.writeHead(to.status, { Location: `${to.path}${search}` }).end();
    return;
  }
  const found = fileFor(to.path);
  if (found === null) {
    response.writeHead(400).end();
    return;
  }
  const { file, status } = found;
  response.statusCode = status;
  for (const rule of rules) {
    if (matches(rule.pattern, path)) for (const [name, value] of rule.headers) response.setHeader(name, value);
  }
  if (status === 404) response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
  response.end(readFileSync(file));
  // This machine only: it serves a build with the owner's Supabase address in it.
}).listen(port, '127.0.0.1', () => {
  // The port asked for, or the free one the system gave for 0.
  console.log(`Serving ${root} at http://localhost:${server.address().port}`);
});
