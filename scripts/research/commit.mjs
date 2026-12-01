// The owner commits research results himself, once per session, not the workflow after each batch:
// one commit for everything waiting, then a push.
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { fileOf, researchRepo } from './paths.mjs';
import { readState } from './state.mjs';

const STAGED = ['sites', 'state', 'queue.jsonl', 'regions.json'];

export function commitMessage(entries, removed = 0) {
  if (entries.length === 0) return removed > 0 ? `Research: ${removed} removed` : 'Research: update state';
  const byTier = new Map();
  for (const { tier } of entries) byTier.set(tier, (byTier.get(tier) ?? 0) + 1);
  // Numeric tiers first, ascending; the unknown tier last.
  const tiers = [...byTier.keys()].sort((a, b) => (a === '?') - (b === '?') || (a === '?' ? 0 : a - b));
  const parts = tiers.map((tier) => `tier ${tier}: ${byTier.get(tier)}`);
  const base = `Research: ${entries.length} ${entries.length === 1 ? 'site' : 'sites'} (${parts.join(', ')})`;
  return removed > 0 ? `${base}; ${removed} removed` : base;
}

const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

// Only the research paths count: whatever else the owner has staged is not ours to commit.
function stagedSites(repo, paths) {
  const tiers = new Map();
  try {
    for (const entry of readState(repo).queue) tiers.set(fileOf(entry.key), entry.tier);
  } catch {
    // Without a queue every tier is unknown.
  }
  const out = git(repo, ['diff', '--cached', '--name-status', '--no-renames', '--', ...paths]);
  const entries = [];
  const removed = [];
  for (const line of out.split('\n')) {
    const [status, file] = line.split('\t');
    const m = /^sites\/(.+)\.json$/.exec(file ?? '');
    if (!m) continue;
    if (/^D/.test(status)) removed.push(m[1]);
    else if (/^[AM]/.test(status)) entries.push({ tier: tiers.get(m[1]) ?? '?' });
  }
  return { entries, removed, anyStaged: out.trim() !== '' };
}

function main(argv) {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  // A pathspec git knows nothing about is an error, and an empty folder is nothing to git; a folder
  // deleted outright is still tracked, so it has to be named.
  const paths = STAGED.filter((p) => git(repo, ['ls-files', '--cached', '--others', '--exclude-standard', '--', p]).trim() !== '');
  try {
    if (paths.length > 0) git(repo, ['add', '-A', '--', ...paths]);
    const { entries, removed, anyStaged } = stagedSites(repo, paths);
    if (!anyStaged) {
      console.log('Nothing to commit.');
      return 0;
    }
    const message = commitMessage(entries, removed.length);
    git(repo, ['commit', '-m', message, '--', ...paths]);
    console.log(message);
    if (removed.length > 0) console.log(`Removed: ${removed.join(', ')}`);
  } catch (error) {
    console.error(error.stderr?.toString().trim() || error.message);
    return 1;
  }
  const push = spawnSync('git', ['-C', repo, 'push'], { encoding: 'utf8' });
  if (push.status !== 0) {
    console.error((push.stderr ?? '').trim() || push.error?.message || 'git push failed');
    return 1;
  }
  console.log(`Pushed. ${((push.stderr ?? '') + (push.stdout ?? '')).trim().split('\n').pop()}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
