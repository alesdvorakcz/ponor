// The places without a position (#235) as files, and what one that was linked tells the research of its
// site. Apart from places.mjs, because next.mjs reads it before it knows that the packages are installed.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { repoPaths } from './paths.mjs';

const MAX_LEADS = 10;
// The brief skips such a URL, as it goes into a shell command.
const UNSAFE_URL = /['`$\s]/;

/** Every place, by its id. One that cannot be read stops the run: collected again, it would stand there twice. */
export function readPlaces(repo) {
  const { places: folder } = repoPaths(repo);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((file) => file.endsWith('.json')).sort().map((file) => {
    let place;
    try {
      place = JSON.parse(readFileSync(path.join(folder, file), 'utf8'));
    } catch (error) {
      throw new Error(`cannot read ${path.join(folder, file)}: ${error.message}`);
    }
    if (`${place?.id}.json` !== file) throw new Error(`cannot read ${path.join(folder, file)}: its id is not its name`);
    return place;
  });
}

/**
 * What the places linked to a site hold about it, or null: the names it is known by, the pages that name it
 * and where they say it lies. Pages to read first, never facts: the check takes no quote from here.
 */
export function leadsFor(places, key) {
  const said = places.filter((place) => place.status === 'linked' && place.link?.key === key).flatMap((place) => place.named_by);
  if (said.length === 0) return null;
  const distinct = (values) => [...new Set(values)].slice(0, MAX_LEADS);
  return {
    names: distinct(said.map(({ name }) => name)),
    pages: distinct(said.map(({ url }) => url).filter((url) => typeof url === 'string' && !UNSAFE_URL.test(url))),
    where: distinct(said.map(({ where }) => where).filter(Boolean)),
  };
}
