// The minimal reproduction of #151, without the app: a worker grows one OPFS file through a sync
// access handle in small writes, and the page answers each write either asynchronously (`mode=idle`)
// or by busy-waiting on a SharedArrayBuffer as expo-sqlite's synchronous bridge does (`mode=spin`).
// In WebKit, `spin` stalls 15 s at each capacity step (0, 1, 2, 4 MiB…); `reserve=<bytes>` raises the
// file and lowers it straight back while the page still awaits, which is #151's fix, and removes it.
//
//   node scripts/web/webkit/mini/server.mjs        # port 8731, cross-origin isolated
//   /tmp/ponor-webkit "http://127.0.0.1:8731/?mode=spin&total=8388608" 90 /tmp/spin.json
//   /tmp/ponor-webkit "http://127.0.0.1:8731/?mode=spin&reserve=16777216&total=8388608" 20 /tmp/fixed.json
//
// The page's result is in the run's `page.bench`: `timeouts` and `slow` list the stalled writes.
// `keep=1&start=<bytes>` (with the harness's STORE_ID and KEEP) appends to a file kept from an
// earlier session, whose capacity starts at its size.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
const dir = new URL('.', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  try {
    const body = await readFile(join(dir, path === '/' ? 'index.html' : path));
    res.writeHead(200, {
      'Content-Type': types[extname(path)] || 'text/html',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(8731, '127.0.0.1', () => console.log('mini on 8731'));
