// A batch agent hands one site back to the queue: the run's web searches are used up, so the site was
// not researched, and that is not the site's failure. The claim goes, no try is lost, and a draft
// stays for the next batch to continue. The line it prints is what the agent returns. `--centre` means a
// centre (#235).
import { pathToFileURL } from 'node:url';

import { SITE_KEY, laneOf, researchRepo } from './paths.mjs';
import { findEntry, releaseSite } from './state.mjs';

const USAGE = 'usage: node scripts/research/release.mjs <key> [--centre] [--repo DIR]';

function main(argv) {
  const repoAt = argv.indexOf('--repo');
  const key = argv.find((arg, i) => !arg.startsWith('--') && (repoAt < 0 || i !== repoAt + 1));
  if (!key || !SITE_KEY.test(key)) {
    console.error(USAGE);
    return 2;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  // With the wrong folder nothing would be freed while the summary says the site is back in the queue.
  let entry;
  try {
    entry = findEntry(repo, key, laneOf(argv));
  } catch (error) {
    console.error(`${error.message}. Nothing was released.`);
    return 1;
  }
  if (entry === null) {
    console.error(`${key} is not in the queue of ${repo}. Nothing was released.`);
    return 1;
  }
  releaseSite(repo, key, laneOf(argv));
  console.log(JSON.stringify({ key, released: 'the web search was refused' }));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
