// Region names research proposed, across all results, so the owner can curate them into regions.json.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { researchRepo, repoPaths } from './paths.mjs';
import { normalise } from './text.mjs';

const EXAMPLES = 3;

export function proposals(results) {
  const groups = new Map();
  for (const result of results) {
    const proposal = result.region?.proposal;
    if (!proposal || typeof proposal.name !== 'string') continue;
    const id = normalise(proposal.name);
    if (id === '') continue;
    // The first spelling seen names the group; "Red Sea" and "red sea" are one proposal.
    if (!groups.has(id)) groups.set(id, { name: proposal.name, countries: [], sites: 0, examples: [] });
    const group = groups.get(id);
    for (const country of proposal.countries ?? []) {
      if (!group.countries.includes(country)) group.countries.push(country);
    }
    group.sites += 1;
    if (group.examples.length < EXAMPLES) group.examples.push(result.key);
  }
  return [...groups.values()].sort((a, b) => b.sites - a.sites || a.name.localeCompare(b.name));
}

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

function main(argv) {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const list = proposals(readResults(repoPaths(repo).sites));
  if (list.length === 0) {
    console.log('No region proposals.');
    return 0;
  }
  const rows = [['name', 'countries', 'sites', 'examples']].concat(
    list.map((p) => [p.name, p.countries.join(', '), String(p.sites), p.examples.join(', ')]),
  );
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  for (const row of rows) console.log(row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
