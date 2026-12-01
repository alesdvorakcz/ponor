// A batch agent reports a real failure for one site. After MAX_FAILURES the site is skipped until
// the owner deletes its line from state/failures.jsonl.
import { pathToFileURL } from 'node:url';

import { researchRepo } from './paths.mjs';
import { recordFailure } from './state.mjs';

const USAGE = 'usage: node scripts/research/fail.mjs <key> --reason "<text>" [--repo DIR]';

function main(argv) {
  const reasonAt = argv.indexOf('--reason');
  const reason = reasonAt >= 0 ? argv[reasonAt + 1] : undefined;
  const repoAt = argv.indexOf('--repo');
  const key = argv.find((arg, i) => !arg.startsWith('--') && i !== reasonAt + 1 && i !== repoAt + 1);
  if (!key || !reason || reason.startsWith('--')) {
    console.error(USAGE);
    return 2;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  recordFailure(repo, key, reason, new Date());
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
