// Lays out what stands at the root of ponor.app, beside the app in `app/` (#229): the last step of
// `npm run web:export`. DESIGN.md §9 has the whole of the published folder.
//
// · Expo copies all of `public/` into the app's own folder, and three of its files work only at the top:
//   Cloudflare Pages reads `_headers` and `_redirects` nowhere else, and a crawler asks the domain for
//   `/robots.txt`. They are moved up.
// · The app's page is copied up. Pages has one page to answer an address that names no file, the
//   `index.html` at the top, so without the copy `/app/dives` would answer nothing. The page names
//   its files by whole paths under `/app`, so it is the same page wherever it is answered from. A website
//   at the root must leave that file the app's (DESIGN.md §10, #229).
import { copyFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const AT_THE_ROOT = ['_headers', '_redirects', 'robots.txt'];

export function placeRoot(dist) {
  for (const name of AT_THE_ROOT) renameSync(join(dist, 'app', name), join(dist, name));
  copyFileSync(join(dist, 'app', 'index.html'), join(dist, 'index.html'));
}
