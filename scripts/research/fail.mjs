// A batch agent reports a real failure for one site. After MAX_FAILURES the site is skipped until
// the owner deletes its line from state/failures.jsonl or marks it *Research first*. A checkout whose scripts cannot start, or a
// region list they cannot read, is not the site's failure, so nothing is logged then, and the claim
// runs out on its own. `--centre` means a centre (#235), which has no region list to read.
import { pathToFileURL } from 'node:url';

import { CENTRES, laneOf, researchRepo } from './paths.mjs';
import { CENTRE_SCRIPTS, preflight, regionListProblem } from './preflight.mjs';
import { recordFailure } from './state.mjs';

const USAGE = 'usage: node scripts/research/fail.mjs <key> --reason "<text>" [--centre] [--repo DIR]';

async function main(argv) {
  const valueOf = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const reason = valueOf('--reason');
  // Drop each flag with its value first, so the key is the first thing left wherever it stands.
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--reason' || argv[i] === '--repo') i++;
    else rest.push(argv[i]);
  }
  const key = rest.find((arg) => !arg.startsWith('--'));
  if (!key || !reason || reason.startsWith('--')) {
    console.error(USAGE);
    return 2;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const lane = laneOf(argv);
  const blocked = lane === CENTRES ? await preflight({ scripts: CENTRE_SCRIPTS }) : ((await preflight()) ?? (await regionListProblem(repo)));
  if (blocked) {
    console.error(`${blocked} That is not the ${lane === CENTRES ? 'centre' : 'site'}'s failure: nothing was recorded, and the claim runs out within 6 hours.`);
    return 1;
  }
  recordFailure(repo, key, reason, new Date(), lane);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
