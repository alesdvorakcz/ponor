// The owner commits research results himself, once per session, not the workflow after each batch:
// one commit for everything waiting, then a push.
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { fileOf, researchRepo } from './paths.mjs';
import { MARKED_TIER, readState } from './state.mjs';

const STAGED = ['sites', 'state', 'queue.jsonl', 'regions.json'];

export function commitMessage(entries, removed = 0) {
  if (entries.length === 0) return removed > 0 ? `Research: ${removed} removed` : 'Research: update state';
  const byTier = new Map();
  for (const { tier } of entries) byTier.set(tier, (byTier.get(tier) ?? 0) + 1);
  // Numeric tiers first, ascending; the unknown tier last.
  const tiers = [...byTier.keys()].sort((a, b) => (a === '?') - (b === '?') || (a === '?' ? 0 : a - b));
  const parts = tiers.map((tier) => `${tier === MARKED_TIER ? 'marked' : `tier ${tier}`}: ${byTier.get(tier)}`);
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
    else if (/^[AM]/.test(status)) entries.push({ tier: tiers.get(m[1]) ?? (m[1].startsWith('site_') ? MARKED_TIER : '?') });
  }
  return { entries, removed, anyStaged: out.trim() !== '' };
}

// Commits on this machine the remote lacks: a push that failed before. With no upstream there is
// nothing to compare against.
function unpushed(repo) {
  const ahead = spawnSync('git', ['-C', repo, 'rev-list', '--count', '@{upstream}..HEAD'], { encoding: 'utf8' });
  return ahead.status === 0 ? Number(ahead.stdout.trim()) : 0;
}

function push(repo) {
  const result = spawnSync('git', ['-C', repo, 'push'], { encoding: 'utf8' });
  if (result.status !== 0) {
    console.error((result.stderr ?? '').trim() || result.error?.message || 'git push failed');
    console.error('Committed locally — run `node scripts/research/commit.mjs` again or `git push` in the research repo.');
    return 1;
  }
  console.log(`Pushed. ${((result.stderr ?? '') + (result.stdout ?? '')).trim().split('\n').pop()}`);
  return 0;
}

function main(argv) {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  // A pathspec git knows nothing about is an error, and an empty folder is nothing to git; a folder
  // deleted outright is still tracked, so it has to be named.
  const paths = STAGED.filter((p) => git(repo, ['ls-files', '--cached', '--others', '--exclude-standard', '--', p]).trim() !== '');
  try {
    if (paths.length > 0) git(repo, ['add', '-A', '--', ...paths]);
    const { entries, removed, anyStaged } = stagedSites(repo, paths);
    if (anyStaged) {
      const message = commitMessage(entries, removed.length);
      git(repo, ['commit', '-m', message, '--', ...paths]);
      console.log(message);
      if (removed.length > 0) console.log(`Removed: ${removed.join(', ')}`);
    } else {
      const waiting = unpushed(repo);
      if (waiting === 0) {
        console.log('Nothing to commit.');
        return 0;
      }
      console.log(`Nothing new to commit; ${waiting} earlier ${waiting === 1 ? 'commit waits' : 'commits wait'} to be pushed.`);
    }
  } catch (error) {
    console.error(error.stderr?.toString().trim() || error.message);
    return 1;
  }
  return push(repo);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
