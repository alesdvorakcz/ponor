// The centres to research (#235), in the order their pages are likely to say something. Tier 1 has a
// website of its own, tier 2 no such website but a contact or an address to search by, tier 3 only a
// name. The rules of what a centre is and what its tags say are the import's.
import { pathToFileURL } from 'node:url';

import { osmValues } from '../catalogue/values.mjs';
import { classifyOsmTags } from '../osm/classify.mjs';
import { nameOf } from '../osm/map.mjs';
import { loadOverpass, position } from '../osm/overpass.mjs';
import { closedDomain, isListed, loadDomainLists } from './domains.mjs';
import { repoPaths, researchRepo } from './paths.mjs';
import { writeQueue } from './queue.mjs';

/** What a centre's own pages may tell us, in the order it is shown: the import's fields of a centre. */
export const HELD_FIELDS = ['website', 'phone', 'email', 'address', 'opening_hours', 'services', 'agencies', 'description'];
const CONTACTS = ['website', 'phone', 'email', 'address'];

/** The addresses in a website value: OSM separates several with `;` and often leaves the scheme out. */
export const websitesIn = (value) =>
  String(value ?? '').split(';').flatMap((part) => {
    const text = part.trim();
    if (text === '' || /\s/.test(text)) return [];
    try {
      const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
      return url.hostname.includes('.') ? [url.href] : [];
    } catch {
      return [];
    }
  });

/** The first address in a website value that is a website of the centre's own, one we may read; else null. */
export const ownWebsite = (value, lists) =>
  websitesIn(value).find((url) => ![lists.social, lists.directory, lists.blocked].some((list) => isListed(url, list)) && closedDomain(url, lists.closed) === null) ?? null;

/** @returns {1 | 2 | 3} */
export const centreTierOf = (held, lists) => {
  if (ownWebsite(held.website, lists) !== null) return 1;
  return CONTACTS.some((field) => held[field] !== undefined) ? 2 : 3;
};

const isHeld = (value) => (Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined);

export const buildCentreQueue = (elements, lists = loadDomainLists()) => {
  const entries = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    if (classifyOsmTags(tags) !== 'centre') continue;
    const name = nameOf(tags);
    if (name === null || position(element) === null) continue;
    const { values } = osmValues(element, 'centre');
    const held = Object.fromEntries(HELD_FIELDS.filter((field) => isHeld(values[field])).map((field) => [field, values[field]]));
    entries.push({
      key: `osm:${element.type}/${element.id}`,
      name,
      lat: values.location.latitude,
      lon: values.location.longitude,
      country: values.country,
      kind: 'centre',
      tier: centreTierOf(held, lists),
      held,
      tags,
    });
  }
  // Plain string order, not localeCompare: the same input must always give the same file.
  return entries.sort((a, b) => a.tier - b.tier || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
};

async function main(argv) {
  const data = await loadOverpass(argv);
  const { centreQueue: file } = repoPaths(researchRepo({ argv, env: process.env, cwd: process.cwd() }));
  return writeQueue(data, file, buildCentreQueue, [1, 2, 3]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
