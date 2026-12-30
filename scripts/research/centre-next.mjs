// Run first by each batch of centres (#235), as next.mjs is for the sites: decides which centres it
// researches and claims them.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { parseCount } from './next.mjs';
import { CENTRES, researchRepo } from './paths.mjs';
import { CENTRE_SCRIPTS, preflight } from './preflight.mjs';
import { claimNext, readState, uncommittedSites } from './state.mjs';

const DEFAULT_COUNT = 10;

async function main(argv) {
  const count = parseCount(argv, DEFAULT_COUNT);
  if (count === null) {
    console.error('usage: node scripts/research/centre-next.mjs [--count N] [--repo DIR]  (N is a positive integer)');
    return 2;
  }
  const blocked = await preflight({ scripts: CENTRE_SCRIPTS });
  if (blocked) {
    console.error(`${blocked} Nothing was claimed.`);
    return 1;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  let state;
  try {
    state = readState(repo, CENTRES);
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const centres = claimNext(repo, state, { count, now: new Date() });
  // Absolute, because the workflow hands it to agents that may run from another folder.
  console.log(JSON.stringify({ repo: path.resolve(repo), centres, uncommitted: uncommittedSites(repo, CENTRES) }, null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
