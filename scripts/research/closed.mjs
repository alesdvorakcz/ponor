// Which domains to list as closed in domains.json, and whether the listed ones still are (#133).
//
//   node scripts/research/closed.mjs [--no-probe] [--repo dir]
//
// It reads every result in sites/ and prints two lists. Candidates: hosts that refused at least
// MIN_ANSWERS pages for a fixed reason, across at least MIN_SITES sites, and on whose pages no fact
// was ever found. And for each domain already listed, one fresh read of a page a researcher wanted
// from it, which shows whether it has opened again. The owner changes the list by hand.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { FIXED_REASONS, closedDomain, hostOf, isListed, loadDomainLists } from './domains.mjs';
import { readPage } from './page.mjs';
import { repoPaths, researchRepo } from './paths.mjs';

export const MIN_ANSWERS = 20;
export const MIN_SITES = 10;

const isFixed = (reason) => FIXED_REASONS.includes(reason);
const within = (host, domain) => host === domain || host.endsWith('.' + domain);
const unreadableOf = (result) => (Array.isArray(result.effort?.unreadable) ? result.effort.unreadable : []);

function hostOrNull(url) {
  try {
    return hostOf(url);
  } catch {
    return null;
  }
}

// Hosts that served a page a fact's quote was found on. A fact cited but never checked proves
// nothing: a researcher may cite a page it could not read.
function readHosts(results) {
  const hosts = new Set();
  for (const result of results) {
    for (const fact of Array.isArray(result.facts) ? result.facts : []) {
      if (fact?.evidence_check !== 'found' || fact.source?.kind === 'osm') continue;
      for (const url of [fact.source?.url, fact.source?.final_url]) {
        const host = typeof url === 'string' ? hostOrNull(url) : null;
        if (host) hosts.add(host);
      }
    }
  }
  return hosts;
}

/**
 * Hosts that look closed: at least MIN_ANSWERS answers with a fixed reason on at least MIN_SITES
 * sites, and no fact found on a page of theirs or of a subdomain. Other answers (a missing page, a
 * timeout) say nothing either way and are not counted. Blocked domains are left out; listed ones
 * are marked, after the new ones.
 */
export function candidates(results, lists, { minAnswers = MIN_ANSWERS, minSites = MIN_SITES } = {}) {
  const tally = new Map();
  for (const result of results) {
    for (const { url, reason } of unreadableOf(result)) {
      if (!isFixed(reason)) continue;
      const host = hostOrNull(url);
      if (!host) continue;
      if (!tally.has(host)) tally.set(host, { answers: 0, sites: new Set(), reasons: new Map() });
      const t = tally.get(host);
      t.answers += 1;
      t.sites.add(result.key);
      t.reasons.set(reason, (t.reasons.get(reason) ?? 0) + 1);
    }
  }
  const read = [...readHosts(results)];
  const found = [];
  for (const [host, t] of tally) {
    if (t.answers < minAnswers || t.sites.size < minSites) continue;
    if (isListed(`https://${host}/`, lists.blocked)) continue;
    if (read.some((h) => within(h, host))) continue;
    found.push({
      domain: host,
      answers: t.answers,
      sites: t.sites.size,
      reasons: [...t.reasons].sort((a, b) => b[1] - a[1]).map(([r]) => r),
      listed: closedDomain(`https://${host}/`, lists.closed) !== null,
    });
  }
  return found.sort((a, b) => a.listed - b.listed || b.answers - a.answers || a.domain.localeCompare(b.domain));
}

/**
 * A page a researcher wanted from the domain, to read again: the latest refused for a fixed reason
 * or as closed, on the host itself before its subdomains; else any refused page; else the home page.
 * A subdomain listed in `closed` on its own is probed for itself, so its pages never stand for this one.
 */
export function pastUrl(results, domain, closed = {}) {
  const lists = { ...closed, [domain]: [] };
  const pages = [];
  for (const result of results) {
    for (const { url, reason } of unreadableOf(result)) {
      const host = hostOrNull(url);
      if (!host || closedDomain(url, lists) !== domain) continue;
      pages.push({ url, at: String(result.researched_at ?? ''), exact: host === domain, telling: isFixed(reason) || reason === 'closed-domain' });
    }
  }
  const rank = (p) => (p.telling ? 2 : 0) + (p.exact ? 1 : 0);
  pages.sort((a, b) => rank(b) - rank(a) || b.at.localeCompare(a.at));
  return pages[0]?.url ?? `https://${domain}/`;
}

// open, closed or unsure; a probe that threw is an `error` of its own (see probe).
export function probeVerdict(page) {
  if (!page.unreadable) return 'open';
  return isFixed(page.unreadable) ? 'closed' : 'unsure';
}

/**
 * One fresh read of `url`, past the closed list (the blocked list still holds), in a cache of its own.
 * The reader rethrows what is not a refusal (a disk error, say); that is this domain's `error`, and
 * the other probes still report.
 */
export async function probe(domain, url, { lists = loadDomainLists(), ...readOptions } = {}) {
  const cacheDir = mkdtempSync(path.join(tmpdir(), 'ponor-closed-'));
  try {
    const page = await readPage(url, { ...readOptions, cacheDir, lists: { ...lists, closed: {} } });
    return { domain, url, answer: page.unreadable ?? 'read', verdict: probeVerdict(page) };
  } catch (err) {
    return { domain, url, answer: String(err?.message ?? err), verdict: 'error' };
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
}

// --- CLI ------------------------------------------------------------------------------------

function readResults(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.json')) continue;
    try {
      results.push(JSON.parse(readFileSync(path.join(dir, file), 'utf8')));
    } catch {
      // An unreadable result is the validator's problem, not this list's.
    }
  }
  return results;
}

function table(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((row) => '  ' + row.map((cell, i) => cell.padEnd(widths[i])).join('   ').trimEnd());
}

const SAYS = {
  open: 'OPEN: it read; take it off the list',
  closed: 'still closed',
  unsure: 'unsure: try another of its pages',
  error: 'error',
};

async function main(argv) {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const lists = loadDomainLists();
  const results = readResults(repoPaths(repo).sites);
  const withLists = results.filter((r) => Array.isArray(r.effort?.unreadable)).length;
  const out = [`${results.length} results, ${withLists} with their unreadable pages.`, ''];

  const found = candidates(results, lists);
  const fresh = found.filter((c) => !c.listed).length;
  out.push(`Candidates: ${MIN_ANSWERS} or more answers with a fixed reason on ${MIN_SITES} or more sites, and no fact found on their pages (${fresh} new, ${found.length - fresh} listed):`);
  if (found.length === 0) out.push('  none');
  else out.push(...table(found.map((c) => [c.listed ? 'listed' : 'new', c.domain, `${c.answers} on ${c.sites} sites`, c.reasons.join(', ')])));
  out.push('');

  const listed = Object.keys(lists.closed);
  if (argv.includes('--no-probe')) {
    out.push(`Closed domains in domains.json: ${listed.length}, not probed (--no-probe).`);
  } else if (listed.length === 0) {
    out.push('Closed domains in domains.json: none.');
  } else {
    out.push(`Closed domains in domains.json, each read once again (${listed.length}):`);
    const probes = await Promise.all(listed.map((d) => probe(d, pastUrl(results, d, lists.closed), { lists })));
    out.push(...table(probes.map((p) => [
      p.domain,
      lists.closed[p.domain].join(', '),
      p.verdict === 'open' ? SAYS.open : `${SAYS[p.verdict]} (${p.answer})`,
      p.url,
    ])));
  }
  console.log(out.join('\n'));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
