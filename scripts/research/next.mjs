// Run first by each batch: decides which sites it researches and at which stage each resumes.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { leadsFor, readPlaces } from './leads.mjs';
import { markedNote, refreshMarks } from './marked.mjs';
import { researchRepo } from './paths.mjs';
import { preflight, regionListProblem } from './preflight.mjs';
import { claimNext, readState, uncommittedSites } from './state.mjs';

const DEFAULT_COUNT = 4;

/** The number after `--count`, `byDefault` without one, or null when it is not a positive whole number. */
export function parseCount(argv, byDefault) {
  const i = argv.indexOf('--count');
  if (i < 0) return byDefault;
  const value = argv[i + 1];
  return value !== undefined && /^[1-9]\d*$/.test(value) ? Number(value) : null;
}

async function main(argv) {
  const count = parseCount(argv, DEFAULT_COUNT);
  if (count === null) {
    console.error('usage: node scripts/research/next.mjs [--count N] [--repo DIR]  (N is a positive integer)');
    return 2;
  }
  // A batch on a broken checkout would claim its sites only for every agent to find its tools dead.
  const blocked = await preflight();
  if (blocked) {
    console.error(`${blocked} Nothing was claimed.`);
    return 1;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const badList = await regionListProblem(repo);
  if (badList) {
    console.error(`${badList} Nothing was claimed.`);
    return 1;
  }
  let places;
  try {
    places = readPlaces(repo);
  } catch (error) {
    console.error(`${error.message}. Nothing was claimed.`);
    return 1;
  }
  const now = new Date();
  let state;
  let marks;
  try {
    marks = await refreshMarks({ repo });
    state = readState(repo);
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  // A site a centre named before anyone placed it brings the pages that name it (#235).
  const sites = claimNext(repo, state, { count, now }).map((site) => {
    const leads = leadsFor(places, site.key);
    return leads === null ? site : { ...site, leads };
  });
  // Absolute, because the workflow hands it to agents that may run from another folder.
  console.log(JSON.stringify({ repo: path.resolve(repo), sites, uncommitted: uncommittedSites(repo), marked: markedNote(state, marks) }, null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
