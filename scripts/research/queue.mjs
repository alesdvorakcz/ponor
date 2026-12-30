// The research queue: every dive site to research, in the order the owner wants them done.
// Tier 1 has a Wikipedia/Wikidata link, tier 2 is a well-described dive spot, tier 3 the rest
// (rows copied from dive-links.com among them), tier 4 the named charted wrecks nobody tagged
// for diving.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { classifyOsmTags } from '../osm/classify.mjs';
import { nameOf } from '../osm/map.mjs';
import { loadOverpass, position, runtimeError } from '../osm/overpass.mjs';
import { repoPaths, researchRepo } from './paths.mjs';

const has = (tags, key) => typeof tags[key] === 'string' && tags[key].trim() !== '';
const hasAny = (tags, keys) => keys.some((key) => has(tags, key));
const hasPrefixed = (tags, prefix) => Object.keys(tags).some((key) => key.startsWith(prefix) && has(tags, key));

// Each is one kind of detail a researcher can start from; two of them make a site "well tagged".
const DETAILS = [
  (t) => hasAny(t, ['scuba_diving:maxdepth', 'scuba_diving:depth', 'depth']),
  (t) => has(t, 'scuba_diving:type') || hasPrefixed(t, 'scuba_diving:type:'),
  (t) => has(t, 'scuba_diving:entry') || hasPrefixed(t, 'scuba_diving:entry:'),
  (t) => has(t, 'description'),
  (t) => hasAny(t, ['website', 'url', 'contact:website']),
];

/** @returns {1 | 2 | 3 | 4} */
export const tierOf = (tags, kind, fromDiveLinks) => {
  if (kind === 'wreck_candidate') return 4;
  if (has(tags, 'wikipedia') || has(tags, 'wikidata')) return 1;
  if (fromDiveLinks) return 3;
  return DETAILS.filter((test) => test(tags)).length >= 2 ? 2 : 3;
};

/**
 * A queue line as research uses it. Its name is the one the place goes by (#120): a queue built before
 * that holds OSM's own name, which may be in a script the reader cannot read, so it is read again from
 * the entry's tags.
 */
export const queueEntry = (entry) => ({ ...entry, name: nameOf(entry.tags ?? {}) ?? entry.name });

export const buildQueue = (elements) => {
  const entries = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const kind = classifyOsmTags(tags);
    if (kind !== 'site' && kind !== 'wreck_candidate') continue;
    const name = nameOf(tags);
    const at = position(element);
    if (name === null || at === null) continue;
    const fromDiveLinks = (tags.source ?? '').includes('dive-links.com');
    entries.push({
      key: `osm:${element.type}/${element.id}`,
      name,
      lat: at.latitude,
      lon: at.longitude,
      kind,
      tier: tierOf(tags, kind, fromDiveLinks),
      from_dive_links: fromDiveLinks,
      tags,
    });
  }
  // Plain string order, not localeCompare: the same input must always give the same file.
  return entries.sort((a, b) => a.tier - b.tier || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
};

/**
 * Builds a queue from an Overpass answer with `build` and writes it to `file`, or says why it cannot;
 * the exit code. The sites' queue and the centres' (centre-queue.mjs) both come from here.
 */
export function writeQueue(data, file, build, tiers) {
  // A partial answer would drop the rest of the world from the queue.
  const stopped = runtimeError(data);
  if (stopped) {
    console.error(`Overpass: ${stopped}`);
    return 1;
  }
  if (!Array.isArray(data.elements) || data.elements.length === 0) {
    console.error('Overpass: returned no elements');
    return 1;
  }
  const queue = build(data.elements);
  mkdirSync(path.dirname(file), { recursive: true });
  // Written beside and renamed, so a batch reading the queue never sees half a file.
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, queue.map((entry) => JSON.stringify(entry) + '\n').join(''));
  renameSync(temp, file);
  for (const tier of tiers) {
    console.log(`tier ${tier}: ${queue.filter((e) => e.tier === tier).length}`);
  }
  console.log(`total: ${queue.length}`);
  return 0;
}

async function main(argv) {
  const data = await loadOverpass(argv);
  const { queue: file } = repoPaths(researchRepo({ argv, env: process.env, cwd: process.cwd() }));
  return writeQueue(data, file, buildQueue, [1, 2, 3, 4]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
