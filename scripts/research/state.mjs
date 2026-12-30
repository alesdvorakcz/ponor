// What the research workflow remembers between batches: which sites are done, claimed by a batch
// that is still running, drafted, or have failed. It is all plain files in the research repo, so a
// batch killed by a usage limit leaves nothing to clean up. The same holds for the centres (#235), which
// are a lane of their own: every function that takes a `lane` means the sites when none is given.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { CENTRES, SITES, fileOf, lanePaths, repoPaths } from './paths.mjs';
import { queueEntry } from './queue.mjs';

export const CLAIM_HOURS = 6;
export const MAX_FAILURES = 2;
/** Before the queue's own tiers: the sites the admin marked *Research first* (#148). */
export const MARKED_TIER = 0;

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

/** The marked sites as they were last read from the server (marked.mjs); none before the first time. */
export function readMarked(repo) {
  const { marked } = repoPaths(repo);
  return existsSync(marked) ? readJsonLines(marked).map((line) => JSON.parse(line)) : [];
}

// A marked place that came from OpenStreetMap is read by its queue entry, whose tags are facts, at the
// pin the place has now. One the queue does not hold, and one a diver added, has a name and a pin.
const markedEntry = (entry, queued) => (queued === undefined ? entry : { ...queued, lat: entry.lat, lon: entry.lon, tier: entry.tier, marked_at: entry.marked_at, loaded_at: entry.loaded_at });

/** Says so when this is no research repo with a queue in it, which is what a wrong folder looks like. */
export function requireQueue(repo, lane = SITES) {
  const { queue } = lanePaths(repo, lane);
  if (!existsSync(queue)) {
    throw new Error(`${path.basename(queue)} is missing: run \`node scripts/research/${lane.builder}\` first`);
  }
}

/** The marked sites, then the queue without them. Reads no other file of work/, which changes under a running batch. */
export function readQueue(repo, lane = SITES) {
  requireQueue(repo, lane);
  const entries = readJsonLines(lanePaths(repo, lane).queue).map((line) => queueEntry(JSON.parse(line)));
  // The admin marks sites only.
  if (lane !== SITES) return entries;
  const marked = readMarked(repo);
  const keys = new Set(marked.map((entry) => entry.key));
  const queued = new Map(entries.filter((entry) => keys.has(entry.key)).map((entry) => [entry.key, entry]));
  return [...marked.map((entry) => markedEntry(entry, queued.get(entry.key))), ...entries.filter((entry) => !keys.has(entry.key))];
}

const claimFile = (repo, key, lane) => path.join(lanePaths(repo, lane).work, `${fileOf(key)}.claim.json`);

/** The entry a batch was handed with its claim, or null. */
function claimedEntry(repo, key, lane) {
  try {
    const { entry } = JSON.parse(readFileSync(claimFile(repo, key, lane), 'utf8'));
    return entry?.key === key ? entry : null;
  } catch {
    return null;
  }
}

/**
 * One site's entry, for the scripts an agent runs: the one its batch was handed, whatever another batch
 * has made of the marked list since (a mark taken back takes the site out of it), else the lists'. Null
 * when neither has it.
 */
export const findEntry = (repo, key, lane = SITES) =>
  claimedEntry(repo, key, lane) ?? readQueue(repo, lane).find((entry) => entry.key === key) ?? null;

/** Every finished result, in the order of its file name; none when there is no `sites/` (`centres/`) yet. */
export function readResults(repo, lane = SITES) {
  const { results: folder } = lanePaths(repo, lane);
  if (!existsSync(folder)) return [];
  const results = [];
  for (const file of readdirSync(folder).sort()) {
    if (!file.endsWith('.json')) continue;
    try {
      results.push(JSON.parse(readFileSync(path.join(folder, file), 'utf8')));
    } catch {
      // An unreadable result is the validator's problem, not that of a script that lists them.
    }
  }
  return results;
}

// A marked site is researched even when it has a result. The result answers the mark only until the
// import has loaded it and closed the mark: one open on a result the server holds was made after it.
function answersMark(file, loadedAt) {
  try {
    const { researched_at: finishedAt } = JSON.parse(readFileSync(file, 'utf8'));
    return loadedAt === null || new Date(finishedAt).getTime() !== new Date(loadedAt).getTime();
  } catch {
    return false;
  }
}

export function readState(repo, lane = SITES) {
  const paths = lanePaths(repo, lane);
  const queue = readQueue(repo, lane);
  const finished = names(paths.results);
  const inWork = names(paths.work);

  const done = new Set();
  const claims = new Map();
  const checked = new Set();
  const drafted = new Set();
  for (const entry of queue) {
    const file = fileOf(entry.key);
    if (finished.has(`${file}.json`) && (entry.tier !== MARKED_TIER || answersMark(path.join(paths.results, `${file}.json`), entry.loaded_at))) {
      done.add(entry.key);
    }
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
  const markedAt = new Map(queue.filter((entry) => entry.tier === MARKED_TIER).map((entry) => [entry.key, entry.marked_at]));
  if (existsSync(paths.failures)) {
    for (const line of readJsonLines(paths.failures)) {
      try {
        const { key, at } = JSON.parse(line);
        // The admin asks for a site again by marking it, so what failed before the mark is forgiven.
        if (markedAt.has(key) && at < markedAt.get(key)) continue;
        if (typeof key === 'string') failures.set(key, (failures.get(key) ?? 0) + 1);
      } catch {
        // One bad line must not stop the whole research run.
      }
    }
  }
  return { lane, queue, done, failures, claims, checked, drafted };
}

// The researcher starts from the whole entry; the workflow can only pass on what it is handed.
function handed(entry, state) {
  const { key, name, lat, lon, tier, kind } = entry;
  const file = fileOf(key);
  const tags = entry.tags ?? {};
  // A centre has one step, so no stage to resume at.
  if (state.lane === CENTRES) return { key, file, name, lat, lon, country: entry.country ?? null, kind, tier, held: entry.held ?? {}, tags };
  const stage = state.checked.has(key) ? 'write' : 'research';
  return { key, file, stage, name, lat, lon, tier, kind, from_dive_links: entry.from_dive_links === true, tags };
}

export function pickNext(state, { count, now }) {
  const picks = [];
  for (const entry of state.queue) {
    if (picks.length >= count) break;
    if (state.done.has(entry.key)) continue;
    if ((state.failures.get(entry.key) ?? 0) >= MAX_FAILURES) continue;
    const expires = state.claims.get(entry.key);
    if (expires && expires.getTime() > now.getTime()) continue;
    picks.push(handed(entry, state));
  }
  return picks;
}

// A claim's file is created only where none exists ('wx'), so of two batches started together only
// one gets a site: reading the state first and writing afterwards would let both through.
function claimOne(work, pick, now, expires, hooks) {
  const { file: stem, stage, ...entry } = pick;
  const file = path.join(work, `${stem}.claim.json`);
  const body = JSON.stringify({ key: pick.key, claimed_at: now.toISOString(), expires_at: expires.toISOString(), entry }, null, 2) + '\n';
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
export function claim(repo, picks, now, hooks = {}, lane = SITES) {
  const { work } = lanePaths(repo, lane);
  mkdirSync(work, { recursive: true });
  const expires = new Date(now.getTime() + CLAIM_HOURS * HOUR_MS);
  return picks.filter((pick) => claimOne(work, pick, now, expires, hooks));
}

/**
 * Picks and claims up to `count` sites in queue order. A site another batch claimed after `state`
 * was read is skipped and the next one in the queue taken instead, so a batch still gets its count.
 */
export function claimNext(repo, state, { count, now }) {
  const { work } = lanePaths(repo, state.lane ?? SITES);
  mkdirSync(work, { recursive: true });
  const expires = new Date(now.getTime() + CLAIM_HOURS * HOUR_MS);
  const claimed = [];
  for (const pick of pickNext(state, { count: Infinity, now })) {
    if (claimed.length >= count) break;
    if (claimOne(work, pick, now, expires, {})) claimed.push(pick);
  }
  return claimed;
}

export function recordFailure(repo, key, reason, now, lane = SITES) {
  const paths = lanePaths(repo, lane);
  mkdirSync(path.dirname(paths.failures), { recursive: true });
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
export function releaseSite(repo, key, lane = SITES) {
  const { work } = lanePaths(repo, lane);
  for (const kind of ['claim', 'checked']) rmSync(path.join(work, `${fileOf(key)}.${kind}.json`), { force: true });
}

/** Files of a folder not yet committed (each new file counts, not its folder), or null when git cannot say. */
export function uncommittedFiles(repo, folder) {
  try {
    const out = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=all', '--', folder], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\n').filter((line) => line.trim() !== '').length;
  } catch {
    return null;
  }
}

/** The finished results of a lane that wait to be committed. */
export const uncommittedSites = (repo, lane = SITES) => uncommittedFiles(repo, path.basename(lanePaths(repo, lane).results));
