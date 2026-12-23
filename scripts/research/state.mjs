// What the research workflow remembers between batches: which sites are done, claimed by a batch
// that is still running, drafted, or have failed. It is all plain files in the research repo, so a
// batch killed by a usage limit leaves nothing to clean up.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { fileOf, repoPaths } from './paths.mjs';
import { queueEntry } from './queue.mjs';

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

/** The queue alone: work/ changes under a running batch, and its files come and go between two reads. */
export function readQueue(repo) {
  const { queue } = repoPaths(repo);
  if (!existsSync(queue)) {
    throw new Error('queue.jsonl is missing: run `node scripts/research/queue.mjs` first');
  }
  return readJsonLines(queue).map((line) => queueEntry(JSON.parse(line)));
}

/** Every finished result, in the order of its file name; none when there is no `sites/` yet. */
export function readResults(repo) {
  const { sites } = repoPaths(repo);
  if (!existsSync(sites)) return [];
  const results = [];
  for (const file of readdirSync(sites).sort()) {
    if (!file.endsWith('.json')) continue;
    try {
      results.push(JSON.parse(readFileSync(path.join(sites, file), 'utf8')));
    } catch {
      // An unreadable result is the validator's problem, not that of a script that lists them.
    }
  }
  return results;
}

export function readState(repo) {
  const paths = repoPaths(repo);
  const queue = readQueue(repo);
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

// A claim's file is created only where none exists ('wx'), so of two batches started together only
// one gets a site: reading the state first and writing afterwards would let both through.
function claimOne(work, pick, now, expires, hooks) {
  const file = path.join(work, `${pick.file}.claim.json`);
  const body = JSON.stringify({ key: pick.key, claimed_at: now.toISOString(), expires_at: expires.toISOString() }, null, 2) + '\n';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, body, { flag: 'wx' });
      return true;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    if (attempt > 0 || !setAsideIfExpired(file, now, hooks)) return false;
  }
  return false;
}

// A claim that cannot be read counts as none, as in readState.
function expired(text, now) {
  try {
    const expires = new Date(JSON.parse(text).expires_at).getTime();
    return Number.isNaN(expires) || expires <= now.getTime();
  } catch {
    return true;
  }
}

// Moves an expired claim out of the way, and says whether the name is free now. Two batches can find
// one claim expired at the same moment: a rename moves a file once, and a batch that moved a claim
// the other had just written in its place puts that claim back and skips the site. `beforeMove` lets
// a test act as that other batch between the read and the move.
function setAsideIfExpired(file, now, { beforeMove = () => {} } = {}) {
  let seen;
  try {
    seen = readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return true;
    throw err;
  }
  if (!expired(seen, now)) return false;
  beforeMove();
  const aside = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.expired`;
  try {
    renameSync(file, aside);
  } catch (err) {
    if (err.code === 'ENOENT') return true;
    throw err;
  }
  const moved = readFileSync(aside, 'utf8');
  rmSync(aside, { force: true });
  if (moved === seen) return true;
  try {
    writeFileSync(file, moved, { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  return false;
}

/** Claims each pick that no live claim holds; returns the picks this batch got. */
export function claim(repo, picks, now, hooks = {}) {
  const { work } = repoPaths(repo);
  mkdirSync(work, { recursive: true });
  const expires = new Date(now.getTime() + CLAIM_HOURS * HOUR_MS);
  return picks.filter((pick) => claimOne(work, pick, now, expires, hooks));
}

/**
 * Picks and claims up to `count` sites in queue order. A site another batch claimed after `state`
 * was read is skipped and the next one in the queue taken instead, so a batch still gets its count.
 */
export function claimNext(repo, state, { count, now }) {
  const { work } = repoPaths(repo);
  mkdirSync(work, { recursive: true });
  const expires = new Date(now.getTime() + CLAIM_HOURS * HOUR_MS);
  const claimed = [];
  for (const pick of pickNext(state, { count: Infinity, now })) {
    if (claimed.length >= count) break;
    if (claimOne(work, pick, now, expires, {})) claimed.push(pick);
  }
  return claimed;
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

/**
 * Hands a claimed site back to the queue with no failure. Its checked file goes too: a site with one
 * resumes at the writer, and this one still has to be researched. The draft stays. As in recordFailure,
 * the claim may by now be another batch's, when this one's ran out: a claim names no batch, and an
 * agent still at work after CLAIM_HOURS is not worth a name in every command.
 */
export function releaseSite(repo, key) {
  const { work } = repoPaths(repo);
  for (const kind of ['claim', 'checked']) rmSync(path.join(work, `${fileOf(key)}.${kind}.json`), { force: true });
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
