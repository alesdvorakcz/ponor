// The owner commits research results himself, once per session, not the workflow after each batch:
// one commit for everything waiting, then a push.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { fileOf, researchRepo } from './paths.mjs';
import { readState } from './state.mjs';

const STAGED = ['sites', 'state', 'queue.jsonl', 'regions.json'];

export function commitMessage(entries) {
  const byTier = new Map();
  for (const { tier } of entries) byTier.set(tier, (byTier.get(tier) ?? 0) + 1);
  // Numeric tiers first, ascending; the unknown tier last.
  const tiers = [...byTier.keys()].sort((a, b) => (a === '?') - (b === '?') || (a === '?' ? 0 : a - b));
  const parts = tiers.map((tier) => `tier ${tier}: ${byTier.get(tier)}`);
  return `Research: ${entries.length} ${entries.length === 1 ? 'site' : 'sites'} (${parts.join(', ')})`;
}

const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

function stagedSites(repo) {
  const tiers = new Map();
  try {
    for (const entry of readState(repo).queue) tiers.set(fileOf(entry.key), entry.tier);
  } catch {
    // Without a queue every tier is unknown.
  }
  const out = git(repo, ['diff', '--cached', '--name-status']);
  const entries = [];
  for (const line of out.split('\n')) {
    const [status, file] = line.split('\t');
    const m = /^sites\/(.+)\.json$/.exec(file ?? '');
    if (!m || !/^[AM]/.test(status)) continue;
    entries.push({ tier: tiers.get(m[1]) ?? '?' });
  }
  return { entries, anyStaged: out.trim() !== '' };
}

function main(argv) {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const paths = STAGED.filter((p) => existsSync(path.join(repo, p)));
  try {
    if (paths.length > 0) git(repo, ['add', '--', ...paths]);
    const { entries, anyStaged } = stagedSites(repo);
    if (!anyStaged) {
      console.log('Nothing to commit.');
      return 0;
    }
    const message = entries.length > 0 ? commitMessage(entries) : 'Research: update state';
    git(repo, ['commit', '-m', message]);
    console.log(message);
  } catch (error) {
    console.error(error.stderr?.toString().trim() || error.message);
    return 1;
  }
  const push = spawnSync('git', ['-C', repo, 'push'], { encoding: 'utf8' });
  if (push.status !== 0) {
    console.error(push.stderr.trim() || push.error?.message || 'git push failed');
    return 1;
  }
  console.log(`Pushed. ${(push.stderr + push.stdout).trim().split('\n').pop()}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
