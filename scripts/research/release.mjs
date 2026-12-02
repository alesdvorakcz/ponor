// A batch agent hands one site back to the queue: the run's web searches are used up, so the site was
// not researched, and that is not the site's failure. The claim goes, no try is lost, and a draft
// stays for the next batch to continue.
import { pathToFileURL } from 'node:url';

import { researchRepo } from './paths.mjs';
import { releaseSite } from './state.mjs';

const USAGE = 'usage: node scripts/research/release.mjs <key> [--repo DIR]';
const KEY = /^osm:(node|way|relation)\/[0-9]+$/;

function main(argv) {
  const repoAt = argv.indexOf('--repo');
  const key = argv.find((arg, i) => !arg.startsWith('--') && (repoAt < 0 || i !== repoAt + 1));
  if (!key || !KEY.test(key)) {
    console.error(USAGE);
    return 2;
  }
  releaseSite(researchRepo({ argv, env: process.env, cwd: process.cwd() }), key);
  console.log(JSON.stringify({ key, released: true }));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
