// What a person should look at in the centres' results (#235), as review.mjs is for the sites'.
//
//   node scripts/research/centre-review.mjs [--only reason,...] [--repo dir]
//
// It reads every result in centres/, decides nothing and changes no result. Its output holds other
// people's sentences and contacts, so it stays out of this repo like the results do.
import { pathToFileURL } from 'node:url';

import { countryAt } from '../catalogue/country.mjs';
import { distanceKm } from '../catalogue/regions.mjs';
import { emailOf, phoneOf, websiteOf } from '../osm/map.mjs';
import { websitesIn } from './centre-queue.mjs';
import { samePhone, urlKey } from './centre-values.mjs';
import { CENTRES } from './paths.mjs';
import { clean, countLines, distance, plural, runList, tally } from './print.mjs';
import { readResults } from './state.mjs';

/** Why a centre is listed, in the order the blocks come. */
export const REASONS = [
  ['closed', 'a page says that it closed'],
  ['dead-website', 'the website does not answer, or is not its own any more'],
  ['not-diving', 'it has nothing to do with diving'],
  ['not-found', 'no page about this very centre was found'],
  ['unproven-website', 'it was found, and nothing says that the website is its own'],
  ['name-only-website', 'the search found its website, and only the name speaks for it'],
  ['differs', 'its pages say otherwise than what we hold'],
  ['one-website', 'another centre has the same website'],
  ['note', 'the researcher left a note'],
];
const ORDER = REASONS.map(([id]) => id);

const shown = (value) => clean(Array.isArray(value) ? value.join(', ') : value);
const signsOf = (result, kind) => result.signs.filter((sign) => sign.kind === kind && sign.evidence_check === 'found');

/** The websites a centre goes by: what its pages say, else what we hold. */
function websitesOf(result) {
  const published = result.facts.filter((f) => f.field === 'website' && f.published).map((f) => f.value);
  return new Set((published.length > 0 ? published : websitesIn(websiteOf(result.osm.tags))).map(urlKey));
}

/** How we know a centre's website; read from the result itself where the check did not say so yet. */
export function proofOf(result) {
  if (result.website_proof !== undefined) return result.website_proof;
  const { tags, lat, lon } = result.osm;
  if (websitesIn(websiteOf(tags)).length > 0) return 'held';
  const of = (field) => result.facts.filter((f) => f.published && f.field === field).map((f) => f.value);
  if (of('website').length === 0) return null;
  const [phone, email] = [phoneOf(tags), emailOf(tags)];
  const isOurs = (phone !== null && of('phone').some((one) => samePhone(phone, one, countryAt(lat, lon)))) || (email !== null && of('email').some((one) => email.toLowerCase().split(/;\s*/).includes(one.toLowerCase())));
  return isOurs ? 'contact' : 'name';
}

/** Each centre's others with the same website, the nearest first. */
function sharing(results) {
  const byWebsite = new Map();
  for (const result of results) for (const key of websitesOf(result)) byWebsite.set(key, [...(byWebsite.get(key) ?? []), result]);
  const others = new Map(results.map((result) => [result.key, []]));
  for (const group of byWebsite.values()) {
    for (const one of group) {
      for (const other of group) {
        if (one === other || others.get(one.key).some((found) => found.other === other)) continue;
        const km = distanceKm({ latitude: one.osm.lat, longitude: one.osm.lon }, other.osm.lat, other.osm.lon);
        others.get(one.key).push({ other, km });
      }
    }
  }
  for (const list of others.values()) list.sort((a, b) => a.km - b.km);
  return others;
}

/** Every centre a person should look at, with its reasons, and the counts. */
export function reviewCentres(results) {
  const others = sharing(results);
  const entries = results
    .map((result) => {
      const holds = {
        closed: signsOf(result, 'closed').length > 0,
        'dead-website': signsOf(result, 'dead_website').length > 0,
        'not-diving': result.kind === 'not_diving',
        'not-found': !result.found,
        'unproven-website': result.found && proofOf(result) === null,
        'name-only-website': result.found && proofOf(result) === 'name',
        differs: result.differs.length > 0,
        'one-website': others.get(result.key).length > 0,
        note: result.review_notes.length > 0,
      };
      return { result, others: others.get(result.key), reasons: ORDER.filter((id) => holds[id]) };
    })
    .filter((entry) => entry.reasons.length > 0);
  const counts = REASONS.map(([reason, says]) => {
    const own = entries.filter((entry) => entry.reasons.includes(reason));
    // One field's differences are often settled in one go: opening times are written in a way of their own.
    const split = reason === 'differs' ? tally(own.flatMap((entry) => entry.result.differs.map(({ field }) => field))) : [];
    return { reason, says, count: own.length, split };
  });
  return { total: results.length, found: results.filter((result) => result.found).length, counts, entries };
}

const quoted = ({ quote, url }) => `"${clean(quote)}" (${clean(url)})`;

// The reader asks for robots.txt first, so when that does not load nobody has asked for the page itself.
const silence = (reason) => (reason === 'robots-unavailable' ? 'robots.txt did not load' : `no answer (${reason})`);

/** One centre with what the decision about it needs. */
export const centreBlock = (result) => block(reviewCentres([result]).entries[0]);

function block({ result, others, reasons }) {
  const { osm } = result;
  const country = countryAt(osm.lat, osm.lon);
  const head = [clean(osm.name), result.key, result.kind, `${osm.lat}, ${osm.lon}`, ...(country === null ? [] : [country])];
  const lines = [reasons.join(', '), `https://www.openstreetmap.org/${osm.id}`];
  for (const sign of signsOf(result, 'closed')) lines.push(`says it closed${sign.date === null ? '' : ` (${sign.date})`}: ${quoted(sign)}`);
  for (const sign of signsOf(result, 'dead_website')) lines.push(sign.quote === null ? `${silence(sign.reason)}: ${clean(sign.url)}` : `not its website any more: ${quoted(sign)}`);
  if (reasons.includes('name-only-website')) {
    const held = [phoneOf(osm.tags), emailOf(osm.tags)].filter(Boolean).map(clean).join(', ');
    for (const f of result.facts.filter((one) => one.published && one.field === 'website')) {
      lines.push(`website found by its name alone: ${clean(f.value)}, we hold ${held === '' ? 'no phone and no e-mail' : held}: ${quoted({ quote: f.quote, url: f.source.url })}`);
    }
  }
  for (const { field, ours, theirs } of result.differs) {
    // For a set, only the members we lack: they are what differs.
    const facts = result.facts.filter((f) => f.published && f.field === field && !(Array.isArray(ours) && ours.includes(f.value)));
    lines.push(`${field}: ours ${shown(ours)}, theirs ${shown(theirs)}: ${facts.map((f) => quoted({ quote: f.quote, url: f.source.url })).join('; ')}`);
  }
  for (const { other, km } of others) lines.push(`the same website: ${clean(other.osm.name)} · ${other.key} · ${distance(km)}`);
  for (const note of result.review_notes) lines.push(`note: ${clean(note)}`);
  lines.push(`${result.found ? 'account' : 'tried'}: ${clean(result.found_because)}`);
  return [head.join(' · '), ...lines.map((line) => `  ${line}`)].join('\n');
}

/** The list as text: the counts, then the blocks that have one of the `only` reasons, in its order. */
export function reportCentres({ total, found, counts, entries }, only = ORDER) {
  const out = [`${plural(total, 'result')}: ${found} found, ${total - found} not found. ${entries.length} to look at.`, '', ...countLines(counts), ''];
  const leading = (entry) => only.findIndex((reason) => entry.reasons.includes(reason));
  // A sort keeps the results' own order inside a reason, which is that of their keys.
  for (const entry of entries.filter((one) => leading(one) >= 0).sort((a, b) => leading(a) - leading(b))) out.push(block(entry), '');
  return out.join('\n').trimEnd();
}

const main = (argv) =>
  runList(argv, ORDER, (repo, only) => {
    const results = readResults(repo, CENTRES);
    return results.length === 0 ? 'No results yet.' : reportCentres(reviewCentres(results), only);
  });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
