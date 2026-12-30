// The check of a dive centre (#235), and its finish in the same step: nothing here is prose, so no writer
// follows. A researcher drafts what the centre's own pages say, each with a verbatim quote; this decides,
// without any model, what is published, sets it beside what we hold, and files the result. `--dry` says
// what it would file, so that a quote copied wrong can be mended while the draft still stands.
import Ajv2020 from 'ajv/dist/2020.js';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { CAPS } from '../catalogue/caps.mjs';
import { callingCodeOf } from '../catalogue/country.mjs';
import { distanceKm } from '../catalogue/regions.mjs';
import { altNames } from '../osm/map.mjs';
import { websitesIn } from './centre-queue.mjs';
import {
  AGENCIES, CENTRE_FIELDS, REACH_KM, SERVICES, agencyIn, contradictions, emailIn, holdsName, isDepthIn, isGeneralName, isPhone, phoneIn, placesOf, spellsName, urlIn, urlKey,
  websiteIn,
} from './centre-values.mjs';
import { MAX_EVIDENCE_WORDS, VOCAB, checkSources, quotedFigures, valueError } from './check.mjs';
import { homeOf, isListed, loadDomainLists, tenantOf } from './domains.mjs';
import { asHaystack, copiedRuns, readUnreadable } from './finish.mjs';
import { folded } from './names.mjs';
import { cachedPage, readPage } from './page.mjs';
import { CENTRES, SITE_KEY, fileOf, lanePaths, readsFile, repoPaths, researchRepo } from './paths.mjs';
import { positionsIn } from './review.mjs';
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

/** Whether a quote gives the year of a date (2026, 2026-06, 2026-06-15), in four digits or in two. */
function yearIn(date, quote) {
  const figures = quote.match(/\d+/g) ?? [];
  return figures.includes(date.slice(0, 4)) || figures.includes(date.slice(2, 4));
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
    if (!problem && !quoteWrong && !quotedFigures(depthQuote).has(round(depth))) errors.push(`${at}.max_depth_m ${depth} is not a figure of depth_quote`);
    else if (!problem && !quoteWrong && !isDepthIn(depthQuote, depth)) errors.push(`${at}.max_depth_m ${depth} has no metres or feet after it in depth_quote: quote it with its unit, or give null`);
  }
  const position = site.coordinates ?? null;
  if (position !== null) {
    if (!isObject(position) || !Number.isFinite(position.lat) || !Number.isFinite(position.lon) || quoteError(position.quote)) {
      errors.push(`${at}.coordinates must be { lat, lon, quote } or null`);
    } else if (!positionsIn(position.quote).some((p) => Math.abs(p.latitude - position.lat) <= SAME_POSITION_DEG && Math.abs(p.longitude - position.lon) <= SAME_POSITION_DEG)) {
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

// Whether something we hold of the centre stands on one of these pages: a number, an e-mail or postal
// address, or its town.
function isKnownOn(pages, { held = {}, tags = {}, country }) {
  const code = callingCodeOf(country ?? null);
  const words = [held.address, tags['addr:city']].filter(Boolean);
  const emails = (held.email ?? '').split(';').map((one) => one.trim()).filter(Boolean);
  return pages.some((raw) => (held.phone && phoneIn(held.phone, raw, code)) || emails.some((one) => emailIn(one, raw)) || words.some((one) => holdsName(raw, one)));
}

/**
 * Whose website a page is on: `own` for the centre's, `general` when only a name many centres have speaks
 * for it, else `other`. The centre's own are the website we hold, and one the draft gives when its quote, on
 * that very website, names the centre, by a name we know or one that website gives it. Where that name is
 * nothing but general words (*Dive Center*), something else we hold of the centre has to stand there too.
 * Each counts with where its address leads, and no page it links to does. A page anywhere else is a lead,
 * however good.
 */
async function ownership({ draft, entry, sourceOf, pageOf, lists }) {
  const tenant = (url) => tenantOf(url, lists.shared);
  const own = new Set();
  const general = new Set();
  for (const url of websitesIn(entry.held?.website)) for (const home of await homesOf(url, pageOf, lists)) own.add(home);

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
    const isProven = speaks(proper) || (proper.length > 0 && speaks(given.filter((name) => !isGeneralName(name))));
    if (!isProven && !speaks([...known, ...given])) continue;
    const pages = infos.filter((info) => homes.includes(tenant(info.source.final_url))).map((info) => info.raw);
    for (const home of homes) (isProven || isKnownOn(pages, entry) ? own : general).add(home);
  }
  return (url) => (own.has(tenant(url)) ? 'own' : general.has(tenant(url)) ? 'general' : 'other');
}

// The quote is on its page; whether it, or for a contact the page around it, gives the value.
function stated(f, info, lists, code) {
  switch (f.field) {
    // The page, not the quote: a quote may stop in the middle of a number.
    case 'phone': return phoneIn(f.value, info.raw, code);
    case 'email': return emailIn(f.value, info.raw);
    case 'website': return websiteIn(f.value, info.raw, [info.source.url, info.source.final_url], lists.shared);
    // As the page writes them, so the value is a part of the quote.
    // The page's own marks as well, as Mo–Fr is not Mo, Fr.
    case 'address':
    case 'opening_hours': return holdsName(f.quote, f.value) && spellsName(info.raw, f.value);
    case 'name': return givesName(f, info);
    case 'agencies': return agencyIn(f.value, f.quote);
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
  else if (owner !== 'own') because = owner === 'general' ? 'general_name' : 'not_own_page';
  else if (!isStated()) because = 'value_not_in_quote';
  return { evidence_check: 'found', because };
}

/**
 * Whose depth a page gives with a quote: the site's when the quote names it, or when it stands in the
 * site's part of the page. A part starts at a line that begins with the name of a site the draft gives,
 * numbering and bullets before it aside; a name inside a sentence starts none, as a guide speaks of the
 * sites next door. What stands before the first such line belongs to nobody else, as on a page about one
 * site with its figures at the top. On one line the longest name counts: *Deep Wall North* is a site of its
 * own, not *Deep Wall* once more.
 */
function depthReader(sites, sourceOf) {
  const names = sites.map((site) => ({ site, name: normalise(site.name) })).sort((a, b) => b.name.length - a.name.length);
  const begins = (line) => names.find(({ name }) => line.startsWith(name) && placesOf(name, line).next().value === 0)?.site;
  const read = new Map();
  // Where each part starts in the page's text, folded as `text` is: line by line, with a space between.
  const partsOf = (url) => {
    if (!read.has(url)) {
      const parts = [];
      let at = 0;
      for (const line of sourceOf(url).raw.split('\n').map(normalise).filter(Boolean)) {
        const site = begins(line) ?? begins(line.replace(/^\d{1,3} /, ''));
        if (site) parts.push({ site, at });
        at += line.length + 1;
      }
      read.set(url, parts);
    }
    return read.get(url);
  };
  return (site) =>
    holdsName(site.depth_quote, site.name) ||
    [...placesOf(normalise(site.depth_quote), sourceOf(site.url).text)].some((at) => {
      const part = partsOf(site.url).findLast((one) => one.at <= at);
      return part === undefined || part.site === site;
    });
}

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
  const code = callingCodeOf(entry.country ?? null);
  const hasItsDepth = depthReader(draft.sites, sourceOf);
  const errors = [];
  const unpublished = [];

  const cited = draft.facts.map((f) => sourceOf(f.url)).filter(({ text }) => text !== null).flatMap(({ source }) => [source.url, source.final_url]);

  // A number or an address of a person's own is not kept at all, not even as unpublished.
  const facts = [];
  draft.facts.forEach((f, i) => {
    if (f.person) return;
    const info = sourceOf(f.url);
    const { evidence_check, because } = judge(f.quote, info, whose, () => stated(f, info, lists, code));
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
      const problem = !onPage(out.depth_quote) ? 'not_found' : hasItsDepth(site) ? null : 'not_this_site';
      if (problem) {
        Object.assign(out, { max_depth_m: null, depth_quote: null });
        unpublished.push(`sites[${i}].max_depth_m: ${problem}`);
      }
    }
    if (because === null && out.coordinates !== null) {
      const problem = !onPage(out.coordinates.quote) ? 'not_found' : positionProblem(out.coordinates, entry, site.abroad);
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

  return {
    entry,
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
