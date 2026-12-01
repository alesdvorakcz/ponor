// What the research workflow remembers between batches: which sites are done, claimed by a batch
// that is still running, drafted, or have failed. It is all plain files in the research repo, so a
// batch killed by a usage limit leaves nothing to clean up.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';

import { fileOf, repoPaths } from './paths.mjs';

export const CLAIM_HOURS = 6;
export const MAX_FAILURES = 2;

const HOUR_MS = 60 * 60 * 1000;

const readJsonLines = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '');

const names = (dir) => {
  try {
    return new Set(readdirSync(dir));
  } catch {
    return new Set();
  }
};

export function readState(repo) {
  const paths = repoPaths(repo);
  if (!existsSync(paths.queue)) {
    throw new Error('queue.jsonl is missing: run `node scripts/research/queue.mjs` first');
  }
  const queue = readJsonLines(paths.queue).map((line) => JSON.parse(line));
  const inSites = names(paths.sites);
  const inWork = names(paths.work);

  const done = new Set();
  const claims = new Map();
  const checked = new Set();
  const drafted = new Set();
  for (const entry of queue) {
    const file = fileOf(entry.key);
    if (inSites.has(`${file}.json`)) done.add(entry.key);
    if (inWork.has(`${file}.claim.json`)) {
      try {
        const claim = JSON.parse(readFileSync(path.join(paths.work, `${file}.claim.json`), 'utf8'));
        const expires = new Date(claim.expires_at);
        if (!Number.isNaN(expires.getTime())) claims.set(entry.key, expires);
      } catch {
        // A half-written claim is as good as none.
      }
    }
    if (inWork.has(`${file}.draft.json`)) {
      drafted.add(entry.key);
      if (inWork.has(`${file}.checked.json`)) {
        const draftTime = statSync(path.join(paths.work, `${file}.draft.json`)).mtimeMs;
        const checkedTime = statSync(path.join(paths.work, `${file}.checked.json`)).mtimeMs;
        // A draft edited after its check has to be checked again.
        if (checkedTime >= draftTime) checked.add(entry.key);
      }
    }
  }

  const failures = new Map();
  if (existsSync(paths.failures)) {
    for (const line of readJsonLines(paths.failures)) {
      try {
        const { key } = JSON.parse(line);
        if (typeof key === 'string') failures.set(key, (failures.get(key) ?? 0) + 1);
      } catch {
        // One bad line must not stop the whole research run.
      }
    }
  }
  return { queue, done, failures, claims, checked, drafted };
}

export function pickNext(state, { count, now }) {
  const picks = [];
  for (const entry of state.queue) {
    if (picks.length >= count) break;
    if (state.done.has(entry.key)) continue;
    if ((state.failures.get(entry.key) ?? 0) >= MAX_FAILURES) continue;
    const expires = state.claims.get(entry.key);
    if (expires && expires.getTime() > now.getTime()) continue;
    picks.push({
      key: entry.key,
      file: fileOf(entry.key),
      stage: state.checked.has(entry.key) ? 'write' : 'research',
      name: entry.name,
      lat: entry.lat,
      lon: entry.lon,
      tier: entry.tier,
      kind: entry.kind,
      // The researcher starts from the whole entry; the workflow can only pass on what it is handed.
      from_dive_links: entry.from_dive_links === true,
      tags: entry.tags ?? {},
    });
  }
  return picks;
}

export function claim(repo, picks, now) {
  const { work } = repoPaths(repo);
  mkdirSync(work, { recursive: true });
  const expires = new Date(now.getTime() + CLAIM_HOURS * HOUR_MS);
  for (const pick of picks) {
    const body = { key: pick.key, claimed_at: now.toISOString(), expires_at: expires.toISOString() };
    writeFileSync(path.join(work, `${pick.file}.claim.json`), JSON.stringify(body, null, 2) + '\n');
  }
}

export function recordFailure(repo, key, reason, now) {
  const paths = repoPaths(repo);
  mkdirSync(paths.state, { recursive: true });
  appendFileSync(paths.failures, JSON.stringify({ key, at: now.toISOString(), reason }) + '\n');
  try {
    unlinkSync(path.join(paths.work, `${fileOf(key)}.claim.json`));
  } catch {
    // No claim to release.
  }
}

/** Site files not yet committed (each new file counts, not its folder), or null when git cannot say. */
export function uncommittedSites(repo) {
  try {
    const out = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=all', '--', 'sites'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\n').filter((line) => line.trim() !== '').length;
  } catch {
    return null;
  }
}
