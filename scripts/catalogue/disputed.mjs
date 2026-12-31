#!/usr/bin/env node
// The places whose pin is all that research doubts (#236), for the owner to look at:
//
//   node scripts/catalogue/disputed.mjs [--all] [--repo DIR]
//
// Each comes with the pin it has and every other position its pages give. The owner says which is right, in
// conversation, and a session records it with answer.mjs; the ones answered are left out unless --all is
// given. It reads the research repo and writes nothing. The output holds other people's sentences, so it stays
// out of this repo like the results do.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { repoPaths, researchRepo } from '../research/paths.mjs';
import { gives, isSamePosition, positionsIn } from '../research/positions.mjs';
import { clean, distance, plural } from '../research/print.mjs';
import { readResults } from '../research/state.mjs';
import { readAnswers } from './answers.mjs';
import { distanceKm } from './regions.mjs';

// A note gives the pin's own position as often as the other one, rounded as its writer liked.
const PIN_ITSELF_KM = 0.1;

const isElsewhere = ({ km }) => km > PIN_ITSELF_KM;

const pageOf = (source) => source.final_url ?? source.url;
const isDiveSite = (fact) => fact.field === 'is_dive_site' && fact.value === 'yes' && fact.published;

/**
 * The positions its pages give, `{ lat, lon, km, quote, url }`: research's own field, then the quotes of its
 * facts, then its notes, as far as it takes to find one off the pin. A page that agrees with the pin is told too.
 */
const positionsOf = ({ osm, positions = [], facts, review_notes: notes }) => {
  const read = (text, quote, url) => positionsIn(text).map(({ latitude, longitude }) => ({ lat: latitude, lon: longitude, quote, url }));
  const measured = (all) => all.map((one) => ({ ...one, km: distanceKm({ latitude: osm.lat, longitude: osm.lon }, one.lat, one.lon) }));
  const found = [];
  for (const some of [
    positions.filter((one) => one.evidence_check === 'found' && gives(one.quote, one)).map(({ lat, lon, quote, url }) => ({ lat, lon, quote, url })),
    facts.filter((fact) => fact.evidence_check === 'found').flatMap(({ evidence, source }) => read(evidence, evidence, pageOf(source))),
    notes.filter(({ kind }) => kind === 'position').flatMap(({ note }) => read(note, null, null)),
  ]) {
    found.push(...measured(some).filter((one) => one.quote !== null || isElsewhere(one)));
    if (found.some(isElsewhere)) break;
  }
  return found.filter((one, i) => found.findIndex((other) => isSamePosition(one, other)) === i);
};

/**
 * The places research calls unclear for their pin, though a page says they are dived. `others` are the other
 * positions, `pages` what the research read, and `needsReading` says that nothing written down gives one, so a
 * page has to be read again.
 */
export const disputedPlaces = (results) =>
  results
    .filter(({ verdict, facts, review_notes: notes }) => verdict === 'unclear' && notes.some(({ kind }) => kind === 'position') && facts.some(isDiveSite))
    .map((result) => {
      const { key, osm, facts, researched_at: researchedAt } = result;
      const others = positionsOf(result);
      return {
        key,
        name: result.compact.name ?? osm.name,
        pin: { lat: osm.lat, lon: osm.lon },
        others,
        note: result.review_notes.filter(({ kind }) => kind === 'position').map(({ note }) => note).join(' '),
        pages: [...new Set(facts.filter(({ source }) => source.kind !== 'osm').map(({ source }) => pageOf(source)))],
        needsReading: !others.some(isElsewhere),
        researchedAt,
      };
    });

const onMap = ({ lat, lon }) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=14/${lat}/${lon}`;
/** A page's address as one word of a shell's, whatever is in it. */
const quoted = (url) => `'${clean(url).replaceAll("'", String.raw`'\''`)}'`;
const round = (value) => Math.round(value * 1e6) / 1e6;

const block = ({ key, name, pin, others, note, pages, needsReading }) => {
  const lines = [`${clean(name ?? '(no name)')} · ${key}`, `  pin    ${pin.lat}, ${pin.lon}  ${onMap(pin)}`];
  for (const { lat, lon, km, quote, url } of others) {
    const at = { lat: round(lat), lon: round(lon) };
    lines.push(`  other  ${at.lat}, ${at.lon}, ${distance(km)} from the pin  ${onMap(at)}`);
    if (quote !== null) lines.push(`         “${clean(quote)}” ${clean(url)}`);
    lines.push(`         answer.mjs position ${key} here --lat ${at.lat} --lon ${at.lon} --url ${url === null ? '<the page that gives it>' : quoted(url)}`);
  }
  if (needsReading) lines.push('  no other position written down: read its pages again');
  lines.push(`  note   ${clean(note)}`, ...pages.map((page) => `  page   ${clean(page)}`));
  return lines.join('\n');
};

/** The list as text. `answers` are the owner's about positions; one from before the pass is about an older one. */
export const report = (results, answers) => {
  const places = disputedPlaces(results);
  const open = places.filter(({ key, researchedAt }) => !answers.has(key) || Date.parse(answers.get(key).at) < Date.parse(researchedAt));
  const answered = places.length - open.length;
  const toRead = places.filter(({ needsReading }) => needsReading).length;
  const count = `${plural(places.length, 'place')} whose pin research doubts, ${toRead} with a page to read again${answered > 0 ? `, ${answered} answered already` : ''}`;
  return [count, ...open.map(block)].join('\n\n');
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { all, repo: named } = parseArgs({ args: process.argv.slice(2), options: { all: { type: 'boolean' }, repo: { type: 'string' } } }).values;
    const repo = researchRepo({ argv: named === undefined ? [] : ['--repo', named], env: process.env, cwd: process.cwd() });
    if (!existsSync(repo)) throw new Error(`The research repo is not there (${repo}): name it with --repo or PONOR_RESEARCH_DIR`);
    console.log(report(readResults(repo), all ? new Map() : readAnswers(repoPaths(repo).answers).position));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
