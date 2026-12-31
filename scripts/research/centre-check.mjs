// The check of a dive centre (#235), and its finish in the same step: nothing here is prose, so no writer
// follows. A researcher drafts what the centre's own pages say, each with a verbatim quote; this decides,
// without any model, what is published, sets it beside what we hold, and files the result. `--dry` says
// what it would file, so that a quote copied wrong can be mended while the draft still stands.
import Ajv2020 from 'ajv/dist/2020.js';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { CAPS } from '../catalogue/caps.mjs';
import { distanceKm } from '../catalogue/regions.mjs';
import { altNames } from '../osm/map.mjs';
import { websitesIn } from './centre-queue.mjs';
import {
  AGENCIES, CENTRE_FIELDS, REACH_KM, SERVICES, agencyIn, contradictions, depthsIn, emailIn, foldFigures, holdsName, isDepthIn, isGeneralName, isPhone, lengthsIn, phoneIn, placesOf,
  samePhone, serviceIn, spellsName, spellsWhole, urlIn, urlKey, websiteIn,
} from './centre-values.mjs';
import { MAX_EVIDENCE_WORDS, VOCAB, checkSources, quotedFigures, valueError } from './check.mjs';
import { homeOf, isListed, loadDomainLists, tenantOf } from './domains.mjs';
import { asHaystack, copiedRuns, readUnreadable } from './finish.mjs';
import { folded } from './names.mjs';
import { cachedPage, readPage } from './page.mjs';
import { CENTRES, SITE_KEY, fileOf, lanePaths, readsFile, repoPaths, researchRepo } from './paths.mjs';
import { positionsIn } from './positions.mjs';
import { findEntry, uncommittedSites } from './state.mjs';
import { countWords, normalise, quoteFound } from './text.mjs';
import { round } from './values.mjs';

export const RESEARCH_VERSION = 1;
export const KINDS = ['dive_centre', 'dive_shop', 'dive_club', 'not_diving', 'unclear'];
/** What a page shows about whether a centre goes on. None of them says that it is open: no page can (#235). */
export const SIGNS = ['activity', 'closed', 'dead_website'];
// A site's types as the catalogue has them, and a cave, which there is a kind of water.
const SITE_TYPES = [...VOCAB.site_types, 'cave'];
const SETS = { services: SERVICES, agencies: AGENCIES };
// Within this of the centre's pin a printed position is the centre's own.
const CENTRE_ITSELF_KM = 0.05;
// About a hundred metres: a page rounds what it prints in one place and not in another.
const SAME_POSITION_DEG = 0.001;
// The reader's answers that mean a website is not there. A refusal (robots, a bot wall) means that it is.
// A server that is gone while its name still stands answers for robots.txt first.
const GONE = /^(?:network|timeout|robots-unavailable|too-many-redirects|http-\d+)$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const isText = (v) => typeof v === 'string' && v.trim() !== '';

const schema = JSON.parse(readFileSync(new URL('./centre-schema.json', import.meta.url), 'utf8'));
const validateSchema = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true }).compile(schema);

export function centreSchemaErrors(result) {
  if (validateSchema(result)) return [];
  return validateSchema.errors.map((e) => `schema: ${e.instancePath || '/'} ${e.message}`);
}

// ---- the draft's shape ----------------------------------------------------------------------

// Exported for centre-find.mjs, whose draft is held to the same rules.
export function isUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\/[^\s/]+\S*$/i.test(value)) return false;
  try {
    return new URL(value).hostname !== '';
  } catch {
    return false;
  }
}

export function quoteError(quote) {
  if (!isText(quote)) return 'must be a non-empty string';
  return countWords(quote) > MAX_EVIDENCE_WORDS ? `is longer than ${MAX_EVIDENCE_WORDS} words` : null;
}

function centreValueError(field, value) {
  if (SETS[field]) return SETS[field].includes(value) ? null : `must be one of ${SETS[field].join('/')}`;
  // One line of plain words of at most 255 characters, the import's cap: a longer one would be cut there.
  const problem = valueError('name', value);
  if (problem) return problem;
  const cap = CAPS.dive_centers[field]?.text;
  if (cap !== undefined && value.length > cap) return `must be at most ${cap} characters`;
  if (field === 'phone' && !isPhone(value)) return 'must be one phone number, of 6 to 15 digits and with no slash';
  if (field === 'email' && !/^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`.]+$/.test(value)) return 'must be one e-mail address';
  if (field === 'website' && !isUrl(value)) return 'must be an http(s) URL';
  return null;
}

/**
 * Whether a quote gives the year of a date (2026, 2026-06, 2026-06-15): in four digits, or in two as a part
 * of a date that agrees with the rest of ours (15.06.26, 6/26, June '26). A bare 26 is anything.
 */
function yearIn(date, quote) {
  const [year, month, day] = date.split('-').map(Number);
  if (new RegExp(`(?<!\\d)${year}(?!\\d)`).test(quote)) return true;
  const short = String(year).slice(2);
  if (new RegExp(`(?<![\\d\\p{L}])['’]${short}(?!\\d)`, 'u').test(quote)) return true;
  const agrees = (one, other) => (month === undefined || one === month || other === month) && (day === undefined || one * other === month * day);
  return (
    [...quote.matchAll(new RegExp(`(?<![\\d.,/-])(\\d{1,2})([./-])\\s?(\\d{1,2})\\2\\s?${short}(?![\\d.,/-]*\\d)`, 'g'))].some(([, one, , other]) => agrees(Number(one), Number(other))) ||
    (day === undefined && [...quote.matchAll(new RegExp(`(?<![\\d.,/-])(\\d{1,2})/${short}(?![\\d.,/-]*\\d)`, 'g'))].some(([, one]) => month === undefined ? Number(one) <= 12 : Number(one) === month))
  );
}

export function signErrors(sign, at) {
  if (!isObject(sign)) return [`${at} must be an object`];
  const errors = [];
  if (!SIGNS.includes(sign.kind)) errors.push(`${at}.kind must be one of ${SIGNS.join('/')}`);
  if (!isUrl(sign.url)) errors.push(`${at}.url must be an http(s) URL`);
  // Only a website that does not answer has nothing to quote.
  if (sign.kind !== 'dead_website' || (sign.quote ?? null) !== null) {
    const problem = quoteError(sign.quote);
    if (problem) errors.push(`${at}.quote ${problem}`);
  }
  if (sign.kind === 'activity' || (sign.date ?? null) !== null) {
    if (typeof sign.date !== 'string' || !/^(?:19|20)\d\d(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(sign.date)) {
      errors.push(`${at}.date must be a year, a month or a day: 2026, 2026-06 or 2026-06-15`);
    } else if (isText(sign.quote) && !yearIn(sign.date, sign.quote)) errors.push(`${at}.date ${sign.date} is not in its quote`);
  }
  return errors;
}

function siteErrors(site, at, seen) {
  if (!isObject(site)) return [`${at} must be an object`];
  const errors = [];
  const nameProblem = valueError('name', site.name);
  if (nameProblem) errors.push(`${at}.name ${nameProblem}`);
  else {
    const { plain } = folded(site.name);
    if (seen.has(plain)) errors.push(`${at}.name "${site.name}" is named twice: keep one record per site`);
    seen.add(plain);
  }
  const quoteProblem = quoteError(site.quote);
  if (quoteProblem) errors.push(`${at}.quote ${quoteProblem}`);
  else if (!nameProblem && !holdsName(site.quote, site.name)) errors.push(`${at}.name "${site.name}" is not in its quote`);
  if (!isUrl(site.url)) errors.push(`${at}.url must be an http(s) URL`);
  for (const flag of ['goes_there', 'abroad']) if (typeof site[flag] !== 'boolean') errors.push(`${at}.${flag} must be true or false`);
  if (!Array.isArray(site.types) || !site.types.every((type) => SITE_TYPES.includes(type))) errors.push(`${at}.types must be a list of ${SITE_TYPES.join('/')}`);
  if ((site.where ?? null) !== null) {
    const problem = valueError('name', site.where);
    if (problem) errors.push(`${at}.where ${problem} (null for none)`);
  }
  const depth = site.max_depth_m ?? null;
  const depthQuote = site.depth_quote ?? null;
  if (depth === null) {
    if (depthQuote !== null) errors.push(`${at}.depth_quote is given without a depth`);
  } else {
    const problem = valueError('max_depth_m', depth) ?? null;
    const quoteWrong = quoteError(depthQuote);
    if (problem) errors.push(`${at}.max_depth_m ${problem}`);
    if (quoteWrong) errors.push(`${at}.depth_quote ${quoteWrong}`);
    if (!problem && !quoteWrong && !quotedFigures(foldFigures(depthQuote)).has(round(depth))) errors.push(`${at}.max_depth_m ${depth} is not a figure of depth_quote`);
    else if (!problem && !quoteWrong && !isDepthIn(depthQuote, depth)) errors.push(`${at}.max_depth_m ${depth} is no depth that depth_quote gives: the deeper end of a range, with metres or feet right after it, or null`);
  }
  const position = site.coordinates ?? null;
  if (position !== null) {
    if (!isObject(position) || !Number.isFinite(position.lat) || !Number.isFinite(position.lon) || quoteError(position.quote)) {
      errors.push(`${at}.coordinates must be { lat, lon, quote } or null`);
    } else if (!positionsIn(position.quote).some(isPosition(position))) {
      errors.push(`${at}.coordinates are not the ones their quote prints: copy those, or give null and a review note`);
    }
  }
  return errors;
}

export function validateCentreDraft(draft, entry) {
  if (!isObject(draft)) return ['the draft is not a JSON object'];
  const errors = [];
  if (draft.key !== entry.key) errors.push(`key "${draft.key}" does not match the queue entry "${entry.key}"`);
  if (typeof draft.found !== 'boolean') errors.push('found must be true or false');
  if (!isText(draft.found_because)) errors.push('found_because must be a non-empty string');
  if (!KINDS.includes(draft.kind)) errors.push(`kind must be one of ${KINDS.join('/')}`);
  if (!Array.isArray(draft.review_notes)) errors.push('review_notes must be an array');
  else draft.review_notes.forEach((note, i) => { if (!isText(note)) errors.push(`review_notes[${i}] must be a non-empty string`); });

  const effort = draft.effort;
  if (!isObject(effort) || !['searches', 'pages_read', 'pages_unreadable'].every((k) => isCount(effort[k]))) {
    errors.push('effort needs non-negative integers searches, pages_read, pages_unreadable');
  } else if (draft.found === false && effort.searches === 0) {
    // As for a site: once a run's searches are used up, a centre nobody looked for reads as one that is not there.
    errors.push('found is false and effort.searches is 0: a centre nobody searched for is not one that cannot be found. Search at least once; never change the count alone. If the search is refused, run release.mjs with --centre');
  } else if (draft.found === true && effort.pages_read === 0) {
    errors.push('found is true and effort.pages_read is 0: a page has to be about this centre');
  }

  for (const list of ['signs', 'facts', 'sites']) if (!Array.isArray(draft[list])) errors.push(`${list} must be an array`);
  if (Array.isArray(draft.signs)) draft.signs.forEach((sign, i) => errors.push(...signErrors(sign, `signs[${i}]`)));
  if (Array.isArray(draft.facts)) {
    draft.facts.forEach((f, i) => {
      const at = `facts[${i}]`;
      if (!isObject(f)) return errors.push(`${at} must be an object`);
      if (!CENTRE_FIELDS.includes(f.field)) errors.push(`${at}.field "${f.field}" is not one of ${CENTRE_FIELDS.join('/')}`);
      else {
        const problem = centreValueError(f.field, f.value);
        if (problem) errors.push(`${at}.value for ${f.field} ${problem}`);
      }
      const quoteProblem = quoteError(f.quote);
      if (quoteProblem) errors.push(`${at}.quote ${quoteProblem}`);
      if (!isUrl(f.url)) errors.push(`${at}.url must be an http(s) URL`);
      if (f.person !== undefined && typeof f.person !== 'boolean') errors.push(`${at}.person must be true or false`);
    });
  }
  if (Array.isArray(draft.sites)) {
    const seen = new Set();
    draft.sites.forEach((site, i) => errors.push(...siteErrors(site, `sites[${i}]`, seen)));
  }
  if (draft.found === false && (draft.facts?.length > 0 || draft.sites?.length > 0)) {
    errors.push('found is false, so the pages are about somebody else: facts and sites must be empty');
  }
  return errors;
}

// ---- what is published ----------------------------------------------------------------------

// A quote on the page of a name fact gives the name, spelled as the page has it.
const givesName = (f, info) => info.text !== null && quoteFound(f.quote, info.text) === 'exact' && holdsName(f.quote, f.value) && spellsName(info.raw, f.value);

const isListedIn = (url, lists) => [lists.directory, lists.blocked, lists.social].some((list) => isListed(url, list));

/**
 * Where a website stands: its own part of the web (`tenantOf`), and the one it leads to when its address
 * redirects. None when it is a directory's, a blocked one or a page on a social network, and never such a
 * page it leads to.
 */
export async function homesOf(website, pageOf, lists) {
  if (isListedIn(website, lists)) return [];
  const { finalUrl } = await pageOf(website);
  return [website, ...(finalUrl && !isListedIn(finalUrl, lists) ? [finalUrl] : [])].map((url) => tenantOf(url, lists.shared));
}

// Whether a contact we hold of the centre stands on one of these pages: a phone, an e-mail address, or its
// street with the number and the town. A town alone is on the page of every centre there, and a street or a
// number alone is anywhere.
function isKnownOn(pages, { held = {}, tags = {}, country = null }) {
  const emails = (held.email ?? '').split(';').map((one) => one.trim()).filter(Boolean);
  const [street, number, town] = [tags['addr:street'] ?? tags['addr:place'], tags['addr:housenumber'], tags['addr:city']];
  const isStreet = [street, number, town].every((part) => typeof part === 'string' && part.trim() !== '');
  return pages.some((raw) =>
    (held.phone && samePhone(held.phone, raw, country)) ||
    emails.some((one) => emailIn(one, raw)) ||
    (isStreet && [`${street} ${number}`, `${number} ${street}`].some((line) => holdsName(raw, line)) && holdsName(raw, town)));
}

/**
 * Whose website a page is on, by the page's address: how we know that it is the centre's (`held`, `contact`,
 * `name`), `general` when only a name many centres have speaks for it, or null for anybody else's. The
 * centre's own are the website we hold, and one the draft gives when its quote, on that very website, names
 * the centre, by a name we know or one that website gives it. Where that name is nothing but general words
 * (*Dive Center*), a contact we hold has to stand there too. Each counts with where its address leads, and
 * no page it links to does. A page anywhere else is a lead, however good.
 */
async function ownership({ draft, entry, sourceOf, pageOf, lists }) {
  const tenant = (url) => tenantOf(url, lists.shared);
  const proofs = new Map();
  // What was proven first and best stays.
  const prove = (homes, proof) => { for (const home of homes) if (!proofs.has(home) || proofs.get(home) === 'general') proofs.set(home, proof); };
  for (const url of websitesIn(entry.held?.website)) prove(await homesOf(url, pageOf, lists), 'held');

  const facts = draft.facts.filter((f) => !f.person);
  const infos = [...new Set([...facts, ...draft.sites].map((x) => x.url))].map(sourceOf).filter(({ text }) => text !== null);
  const known = [entry.name, ...altNames(entry.tags ?? {})];
  const proper = known.filter((name) => !isGeneralName(name));
  for (const f of facts) {
    const { text, source } = sourceOf(f.url);
    if (f.field !== 'website' || text === null || quoteFound(f.quote, text) !== 'exact') continue;
    const homes = await homesOf(f.value, pageOf, lists);
    if (!homes.includes(tenant(source.final_url))) continue;
    const given = facts.filter((one) => one.field === 'name' && givesName(one, sourceOf(one.url)) && homes.includes(tenant(sourceOf(one.url).source.final_url))).map((one) => one.value);
    const speaks = (names) => names.some((name) => holdsName(f.quote, name));
    if (!speaks([...known, ...given])) continue;
    const pages = infos.filter((info) => homes.includes(tenant(info.source.final_url))).map((info) => info.raw);
    const isNamed = speaks(proper) || (proper.length > 0 && speaks(given.filter((name) => !isGeneralName(name))));
    prove(homes, isKnownOn(pages, entry) ? 'contact' : isNamed ? 'name' : 'general');
  }
  return (url) => proofs.get(tenant(url)) ?? null;
}

const PROOFS = ['name', 'contact', 'held'];

/**
 * How we know the website a result rests on, the weakest of the pages it publishes from: a name alone may be
 * another centre's. Null when nothing speaks for the pages that were cited.
 */
function websiteProof(published, cited, entry, whose) {
  const proofOf = (urls) => PROOFS.find((proof) => urls.some((url) => whose(url) === proof)) ?? null;
  if (published.length > 0) return proofOf(published);
  if (cited.length > 0) return proofOf(cited);
  return websitesIn(entry.held?.website).length > 0 ? 'held' : null;
}

// The quote is on its page; whether it, or for a contact the page around it, gives the value.
function stated(f, info, lists, country) {
  switch (f.field) {
    // The page, not the quote: a quote may stop in the middle of a number.
    case 'phone': return phoneIn(f.value, info.raw, country);
    case 'email': return emailIn(f.value, info.raw);
    case 'website': return websiteIn(f.value, info.raw, [info.source.url, info.source.final_url], lists.shared);
    // As the page writes them, so the value is a part of the quote, with the page's own marks: Mo–Fr is not
    // Mo, Fr.
    case 'address':
    case 'opening_hours': return holdsName(f.quote, f.value) && spellsWhole(info.raw, f.value);
    case 'name': return givesName(f, info);
    case 'agencies': return agencyIn(f.value, f.quote);
    case 'services': return serviceIn(f.value, f.quote);
    default: return true;
  }
}

function judge(quote, info, whose, isStated) {
  if (info.blocked) return { evidence_check: 'unchecked', because: 'blocked_source' };
  if (info.text === null) return { evidence_check: 'unchecked', because: 'unchecked' };
  // Only an exact match counts, as for a site: a near one can be a changed number.
  if (quoteFound(quote, info.text) !== 'exact') return { evidence_check: 'not_found', because: 'not_found' };
  // By the page the reader ended on: an address of the centre's may lead to anybody.
  const owner = whose(info.source.final_url);
  let because = null;
  if (info.source.kind === 'directory') because = 'directory';
  else if (owner === null || owner === 'general') because = owner === 'general' ? 'general_name' : 'not_own_page';
  else if (!isStated()) because = 'value_not_in_quote';
  return { evidence_check: 'found', because };
}

/**
 * Whose a figure is that a page gives with a quote, a depth or a position. Inside the quote it belongs to the
 * last site named before it, the longest name first: *Deep Wall North* is a site of its own. A quote that
 * names none before it is read on the page, where each site has its part: from a line that begins with its
 * name, numbering and bullets aside, or, for a site with no such line, from the line its own quote stands in.
 * Other names inside a sentence start none, as a guide speaks of the sites next door. A figure belongs to
 * nobody after two names in a row, as in a column of names beside a column of figures, and before the first
 * part, unless the page is about this site alone. Where a figure stands right over the first of several
 * names and none after the last, the page gives them over the names, and only one on the line of the name
 * counts.
 */
function figureReader(sites, sourceOf) {
  const names = sites.map((site) => ({ site, name: normalise(site.name) })).sort((a, b) => b.name.length - a.name.length);
  // Every drafted name in a text, but for one inside a longer one.
  const namesIn = (text) => {
    const all = names.flatMap(({ site, name }) => [...placesOf(name, text)].map((start) => ({ site, start, end: start + name.length })));
    return all.filter((one) => !all.some((other) => other.site !== one.site && other.start <= one.start && other.end >= one.end));
  };

  const read = new Map();
  const partsOf = (url) => {
    if (!read.has(url)) read.set(url, splitPage(url));
    return read.get(url);
  };
  function splitPage(url) {
    const lines = [];
    let at = 0;
    for (const line of sourceOf(url).raw.split('\n')) {
      const text = normalise(line);
      if (text === '') continue;
      const begun = [text, text.replace(/^\d{1,3} /, '')].flatMap((line) => names.filter(({ name }) => line.startsWith(name) && placesOf(name, line).next().value === 0).slice(0, 1).map((one) => ({ ...one, line })))[0];
      lines.push({ at, raw: line, sites: begun ? [begun.site] : [], isBare: begun !== undefined && begun.line === begun.name });
      at += text.length + 1;
    }
    for (const { site, name } of names) {
      if (site.url !== url || lines.some((line) => line.sites.includes(site))) continue;
      const quote = normalise(site.quote);
      for (const start of placesOf(quote, sourceOf(url).text)) {
        const line = lines.findLast((one) => one.at <= start + Math.max(0, quote.indexOf(name)));
        if (line && !line.sites.includes(site)) line.sites.push(site);
      }
    }
    const first = lines.findIndex((line) => line.sites.length > 0);
    const last = lines.findLastIndex((line) => line.sites.length > 0);
    const hasFigure = ({ raw }) => lengthsIn(raw).length > 0 || positionsIn(raw).length > 0;
    const isMany = new Set(lines.flatMap((line) => line.sites)).size > 1;
    return {
      parts: lines.map((line, i) => ({ ...line, isInRow: line.isBare && lines[i - 1]?.isBare === true && lines[i - 1].sites[0] !== line.sites[0] })).filter((line) => line.sites.length > 0),
      isOver: isMany && first > 0 && hasFigure(lines[first - 1]) && !lines.slice(last).some(hasFigure),
      lineOf: (place) => lines.findLast((line) => line.at <= place),
    };
  }

  const isOnPage = (site, at) => {
    const { parts, isOver, lineOf } = partsOf(site.url);
    const part = parts.findLast((one) => one.at <= at);
    if (part) return part.sites.length === 1 && part.sites[0] === site && !part.isInRow && (!isOver || lineOf(at).at === part.at);
    return sites.every((other) => other === site || other.url !== site.url) && parts.every((one) => one.sites.every((other) => other === site));
  };

  /** `starts`: where the figure begins in the quote. */
  return (site, quote, starts) => {
    const whole = normalise(quote);
    return starts.some((start) => {
      const before = normalise(quote.slice(0, start));
      const figure = before.length + (whole[before.length] === ' ' ? 1 : 0);
      // The figure of a name (*30 m Reef*) is no depth.
      if (namesIn(whole).some((one) => one.start <= figure && figure < one.end)) return false;
      const places = [...placesOf(whole, sourceOf(site.url).text)];
      const named = namesIn(before);
      if (named.length === 0) return places.some((at) => isOnPage(site, at + figure));
      const last = named.reduce((one, other) => (other.start > one.start ? other : one));
      const { isOver, lineOf } = partsOf(site.url);
      return last.site === site && (!isOver || places.some((at) => lineOf(at + last.start) === lineOf(at + figure)));
    });
  };
}

const isPosition = ({ lat, lon }) => (p) => Math.abs(p.latitude - lat) <= SAME_POSITION_DEG && Math.abs(p.longitude - lon) <= SAME_POSITION_DEG;

// Where a quote prints a position: the last place from which it can still be read.
const positionStarts = (quote, position) =>
  [...quote.matchAll(/(?<![\d.])[-NSEW]?\s?\d/g)].map((m) => m.index).filter((start) => positionsIn(quote.slice(start)).some(isPosition(position))).slice(-1);

// Why a printed position is not the site's, or null: it lies beyond the reach of the centre, or it is the
// centre's own, which a page prints far more often. A trip abroad may go anywhere.
function positionProblem({ lat, lon }, entry, abroad) {
  if (abroad) return null;
  const km = distanceKm({ latitude: entry.lat, longitude: entry.lon }, lat, lon);
  if (km > REACH_KM) return 'out_of_reach';
  return km <= CENTRE_ITSELF_KM ? 'centre_itself' : null;
}

const sourceShape = ({ source }) => ({ url: source.url, final_url: source.final_url, read_at: source.read_at });

/** The pages some quotes are cited from, each read once: what check.mjs knows of a source, by its URL. */
export async function readSources(quoted, pageOf, lists) {
  const urls = [...new Set(quoted.map((x) => x.url))];
  const byNumber = await checkSources({ sources: urls.map((url, i) => ({ n: i, url, kind: 'dive_centre' })) }, pageOf, lists);
  const infos = new Map(urls.map((url, i) => [url, byNumber.get(i)]));
  return (url) => infos.get(url);
}

/**
 * A sign with what the check says of it, and why it is none (`problem`) or null: its quote found, or a
 * website that does not answer. A dead website is the one we hold (`website`), at its address or its home
 * page: another page that is gone says nothing of it.
 */
export async function checkSign(sign, { sourceOf, pageOf, website, lists }) {
  const out = { kind: sign.kind, date: sign.date ?? null, quote: sign.quote ?? null, url: sign.url, evidence_check: 'not_found', reason: null };
  if (sign.kind === 'dead_website') {
    const addresses = websitesIn(website).flatMap((url) => [url, homeOf(url, lists.shared)]).map(urlKey);
    if (!addresses.includes(urlKey(sign.url))) return { sign: out, problem: 'not_the_held_website' };
  }
  if (out.quote !== null) {
    const { text } = sourceOf(sign.url);
    out.evidence_check = text === null ? 'unchecked' : quoteFound(sign.quote, text) === 'exact' ? 'found' : 'not_found';
  } else {
    out.reason = (await pageOf(sign.url)).unreadable ?? null;
    if (GONE.test(out.reason ?? '')) out.evidence_check = 'found';
  }
  return { sign: out, problem: out.evidence_check === 'found' ? null : out.quote === null ? 'not_dead' : out.evidence_check };
}

/**
 * A website's address as somebody saw it: a path nobody read (`cited`, `wasRead`) and the page does not
 * print may not be there at all, but its website is, so that is what is left. `isCut` says so.
 */
export function seenWebsite(value, { cited, raw, wasRead, lists }) {
  const home = homeOf(value, lists.shared);
  const key = urlKey(value);
  const isSeen = key === urlKey(home) || cited.some((url) => urlKey(url) === key) || urlIn(value, raw) || wasRead(value);
  return isSeen ? { website: value, isCut: false } : { website: home, isCut: true };
}

/**
 * What the check makes of a draft. `wasRead` says whether the reader has read a page that no fact cites, so
 * that a website's address is one somebody saw.
 */
export async function checkCentre({ draft, entry, pageOf, lists, wasRead = () => false }) {
  const sourceOf = await readSources([...draft.facts, ...draft.sites, ...draft.signs.filter((sign) => sign.quote)], pageOf, lists);
  const whose = await ownership({ draft, entry, sourceOf, pageOf, lists });
  const country = entry.country ?? null;
  const isOf = figureReader(draft.sites, sourceOf);
  const errors = [];
  const unpublished = [];

  const cited = draft.facts.map((f) => sourceOf(f.url)).filter(({ text }) => text !== null).flatMap(({ source }) => [source.url, source.final_url]);

  // A number or an address of a person's own is not kept at all, not even as unpublished.
  const facts = [];
  draft.facts.forEach((f, i) => {
    if (f.person) return;
    const info = sourceOf(f.url);
    const { evidence_check, because } = judge(f.quote, info, whose, () => stated(f, info, lists, country));
    if (because) unpublished.push(`facts[${i}]: ${because}`);
    if (f.field === 'about') {
      const [run] = copiedRuns(f.value, [f.quote, info.raw ?? ''].map(asHaystack));
      if (run) errors.push(`facts[${i}].value for about repeats its page, "${run}": say it in your own words`);
    }
    let { value } = f;
    if (f.field === 'website' && because === null) {
      const { website, isCut } = seenWebsite(value, { cited, raw: info.raw, wasRead, lists });
      value = website;
      if (isCut) unpublished.push(`facts[${i}].value: path_not_seen`);
    }
    facts.push({ field: f.field, value, quote: f.quote, source: sourceShape(info), evidence_check, published: because === null, unpublished_because: because });
  });

  const sites = draft.sites.map((site, i) => {
    const info = sourceOf(site.url);
    const { evidence_check, because } = judge(site.quote, info, whose, () => spellsName(info.raw, site.name));
    if (because) unpublished.push(`sites[${i}]: ${because}`);
    const onPage = (quote) => info.text !== null && quoteFound(quote, info.text) === 'exact';
    const out = {
      name: site.name,
      quote: site.quote,
      url: site.url,
      goes_there: site.goes_there,
      abroad: site.abroad,
      max_depth_m: site.max_depth_m ?? null,
      depth_quote: site.depth_quote ?? null,
      types: [...new Set(site.types)],
      where: site.where ?? null,
      coordinates: site.coordinates ? { lat: site.coordinates.lat, lon: site.coordinates.lon, quote: site.coordinates.quote } : null,
      evidence_check,
      published: because === null,
      unpublished_because: because,
    };
    // A site stands without its depth or its position when only those are not proven.
    if (because === null && out.depth_quote !== null) {
      const problem = !onPage(out.depth_quote) ? 'not_found' : isOf(site, foldFigures(out.depth_quote), depthsIn(out.depth_quote, out.max_depth_m)) ? null : 'not_this_site';
      if (problem) {
        Object.assign(out, { max_depth_m: null, depth_quote: null });
        unpublished.push(`sites[${i}].max_depth_m: ${problem}`);
      }
    }
    if (because === null && out.coordinates !== null) {
      const { quote } = out.coordinates;
      const problem = !onPage(quote) ? 'not_found' : isOf(site, quote, positionStarts(quote, out.coordinates)) ? positionProblem(out.coordinates, entry, site.abroad) : 'not_this_site';
      if (problem) {
        out.coordinates = null;
        unpublished.push(`sites[${i}].coordinates: ${problem}`);
      }
    }
    return out;
  });

  const signs = [];
  for (const [i, sign] of draft.signs.entries()) {
    const { sign: checked, problem } = await checkSign(sign, { sourceOf, pageOf, website: entry.held?.website, lists });
    signs.push(checked);
    if (problem) unpublished.push(`signs[${i}]: ${problem}`);
  }

  const finalOf = (x) => sourceOf(x.url).source.final_url;
  const published = [...draft.facts.filter((f) => !f.person).filter((f, i) => facts[i].published), ...draft.sites.filter((site, i) => sites[i].published)].map(finalOf);
  const read = [...draft.facts.filter((f) => !f.person), ...draft.sites].filter((x) => sourceOf(x.url).text !== null).map(finalOf);

  return {
    entry,
    website_proof: draft.found ? websiteProof(published, read, entry, whose) : null,
    found: draft.found,
    found_because: draft.found_because,
    kind: draft.kind,
    signs,
    facts,
    differs: contradictions(entry, facts.filter((f) => f.published)),
    sites,
    review_notes: draft.review_notes,
    effort: draft.effort,
    errors,
    unpublished,
    dropped_personal: draft.facts.filter((f) => f.person).length,
  };
}

export function centreResult(checked, { researchedAt, unreadable }) {
  const { entry, effort } = checked;
  return {
    key: entry.key,
    osm: { id: entry.key.slice('osm:'.length), name: entry.name, lat: entry.lat, lon: entry.lon, tags: entry.tags ?? {} },
    research_version: RESEARCH_VERSION,
    researched_at: researchedAt,
    found: checked.found,
    found_because: checked.found_because,
    kind: checked.kind,
    website_proof: checked.website_proof,
    signs: checked.signs,
    facts: checked.facts,
    differs: checked.differs,
    sites: checked.sites,
    review_notes: checked.review_notes,
    effort: { searches: effort.searches, pages_read: effort.pages_read, pages_unreadable: effort.pages_unreadable, unreadable },
  };
}

// ---- CLI ------------------------------------------------------------------------------------

/** Whether the reader has read a page into this cache, whichever way its last slash is written. */
export const readBefore = (cache) => (url) => [url, url.replace(/\/$/, ''), `${url}/`].some((one) => cachedPage(one, cache)?.text !== undefined);

const USAGE = 'usage: node scripts/research/centre-check.mjs <key> [--dry] [--repo DIR]';

async function checkAndFile(key, repo, dry, fail) {
  const { work, results } = lanePaths(repo, CENTRES);
  const { cache } = repoPaths(repo);
  const entry = findEntry(repo, key, CENTRES);
  if (!entry) return fail([`${key} is not in the queue of ${repo}`]);

  const draftFile = path.join(work, `${fileOf(key)}.draft.json`);
  let draft;
  try {
    draft = JSON.parse(readFileSync(draftFile, 'utf8'));
  } catch (err) {
    return fail([err.code === 'ENOENT' ? `file not found: ${draftFile}` : `cannot read ${draftFile}: ${err.message}`]);
  }
  const errors = validateCentreDraft(draft, entry);
  if (errors.length) return fail(errors);

  const pageOf = async (url) => cachedPage(url, cache) ?? readPage(url, { cacheDir: cache });
  const checked = await checkCentre({ draft, entry, pageOf, lists: loadDomainLists(), wasRead: readBefore(cache) });
  if (checked.errors.length) return fail(checked.errors);
  const reads = readsFile(work, key);
  const result = centreResult(checked, { researchedAt: new Date().toISOString(), unreadable: readUnreadable(reads) });
  const problems = centreSchemaErrors(result);
  if (problems.length) return fail(problems);

  if (!dry) {
    mkdirSync(results, { recursive: true });
    const out = path.join(results, `${fileOf(key)}.json`);
    const temp = `${out}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(result, null, 2) + '\n');
    renameSync(temp, out);
    for (const file of [draftFile, path.join(work, `${fileOf(key)}.claim.json`), reads]) rmSync(file, { force: true });
  }
  console.log(JSON.stringify({
    key,
    filed: !dry,
    found: result.found,
    kind: result.kind,
    website_proof: result.website_proof,
    facts: result.facts.length,
    quotes_found: result.facts.filter((f) => f.evidence_check === 'found').length,
    published: result.facts.filter((f) => f.published).length,
    sites: result.sites.filter((site) => site.published).length,
    differs: result.differs.length,
    signs: [...new Set(result.signs.filter((sign) => sign.evidence_check === 'found').map((sign) => sign.kind))],
    unpublished: checked.unpublished,
    dropped_personal: checked.dropped_personal,
    pages_unreadable: result.effort.pages_unreadable,
    uncommitted: uncommittedSites(repo, CENTRES),
  }));
  return 0;
}

async function main(argv) {
  const repoAt = argv.indexOf('--repo');
  const key = argv.find((arg, i) => !arg.startsWith('--') && (repoAt < 0 || i !== repoAt + 1));
  if (!key || !SITE_KEY.test(key)) {
    console.error(USAGE);
    return 2;
  }
  const fail = (errors) => {
    console.log(JSON.stringify({ key, errors }));
    return 1;
  };
  // The researcher reads one JSON line whatever happens; a stack trace would leave it guessing.
  try {
    return await checkAndFile(key, researchRepo({ argv, env: process.env, cwd: process.cwd() }), argv.includes('--dry'), fail);
  } catch (err) {
    return fail([`check failed: ${err.message}`]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
