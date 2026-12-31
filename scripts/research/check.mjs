// The check: the heart of "only facts found on a page". A researcher writes a draft of facts, each
// with a source and a verbatim quote; this decides, without any model, which facts are published.
// A fact whose quote is not on its page is dropped, and a value only one directory repeats is too.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { inLatinLetters, osmFacts } from '../osm/map.mjs';
import { isListed, kindOf, loadDomainLists, publisherOf } from './domains.mjs';
import { cachedPage, readPage } from './page.mjs';
import { fileOf, repoPaths, researchRepo } from './paths.mjs';
import { gives, hasPositionQuote, positionsIn } from './positions.mjs';
import { findEntry } from './state.mjs';
import { countWords, normalise, quoteFound, spelledIn } from './text.mjs';
import { FIELDS, NUMBER_BOUNDS, pickValues, round } from './values.mjs';

export const VOCAB = {
  current: ['none', 'mild', 'moderate', 'strong', 'variable'],
  water_body: ['ocean', 'lake', 'river', 'quarry', 'cave', 'pool'],
  site_types: ['wreck', 'reef', 'wall', 'pinnacle', 'canyon', 'swim_through', 'muck', 'drift', 'blue_water'],
  entry: ['shore', 'boat', 'other'],
  is_dive_site: ['yes', 'no'],
  notice: ['sensitive', 'prohibited'],
};
const SOURCE_KINDS = ['dive_centre', 'wikipedia', 'wikivoyage', 'official', 'article', 'directory', 'other'];
const REVIEW_KINDS = ['identity', 'position', 'name', 'conflict'];
const SCOPES = ['site', 'area'];
const MAX_TEXT = 255;
export const MAX_EVIDENCE_WORDS = 25;
// A verdict rests on one sentence, not a keyword: "diving" alone proves nothing either way.
const VERDICT_FIELDS = ['is_dive_site', 'notice'];
const MIN_VERDICT_WORDS = 5;

// What nobody sees in a name: control characters, and the marks that turn the direction of text or
// take no room. The two joiners Persian and Indic names are written with are not among them.
const INVISIBLE = /[\p{Cc}\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f]/u;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;

// ---- the figures a quote writes -------------------------------------------------------------

export const FEET_TO_M = 0.3048;
// The unit written right after a figure. Feet come as ft, fsw (feet of sea water), German Fuß or
// Fuss, French pied, or a straight or curly apostrophe (US pages write "100’"); an apostrophe
// followed by a letter is English's "1940's", not feet. `\b` cannot end a word in ß, so a letter
// test does. A bare F counts only in upper case, so "8 f." never reads as Fahrenheit.
const UNITS = [
  ['feet', /^\s*(?:(?:ft|feet|foot|fsw|fu(?:ß|ss)|pieds?)(?!\p{L})|′|['’](?![A-Za-z]))/iu],
  ['fahrenheit', /^\s*(?:[°º]\s*)?F\b/],
  ['fahrenheit', /^\s*(?:degrees?\s+|[°º]\s*)?fahrenheit\b/i],
  // Before Christ in English and the languages of the coasts research reads most (German, French,
  // Italian and Spanish, Croatian, Czech, Greek), after an optional ordinal dot: "80. pr. Kr.".
  ['bc', /^\.?\s*(?:B\.?\s?C\.?(?:\s?E\.?)?(?![A-Za-z])|v\.\s?Chr\.|av\.\s?J\.?-?C\.|a\.\s?C\.|pr\.\s?Kr\.|př\.\s?(?:n\.\s?l\.|Kr\.)|π\.\s?Χ\.)/],
];
const CONVERT = {
  feet: (n) => n * FEET_TO_M,
  fahrenheit: (n) => ((n - 32) * 5) / 9,
  bc: (n) => -Math.abs(n),
};
// What joins the two ends of a range; an OpenStreetMap value also lists with `;` and `,`.
const RANGE_JOIN = /^\s*(?:[-–—]|to|and)\s*$/i;
const LIST_JOIN = /^\s*(?:[-–—;,]|to|and)\s*$/i;

const unitAfter = (rest) => UNITS.find(([, pattern]) => pattern.test(rest))?.[0] ?? null;

// Every figure the text writes in digits, rounded to 0.1 as values are, in the unit written after
// it: a figure in feet or °F allows only its conversion, the one the brief tells the researcher to
// make, a year before Christ only its negative, and one in metres, °C or no unit only itself. The
// ends of a range take the unit written after the last ("9–30 m", "30–100 ft"). A comma before
// exactly three digits groups thousands ("1,200 ft"); any other comma is a decimal point ("4,6 m"),
// except in an OpenStreetMap value, which lists figures with it (`8,24`). A minus sign before a
// figure allows it negative too.
const THOUSANDS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const numberOf = (s) => Number(THOUSANDS.test(s) ? s.replace(/,/g, '') : s.replace(',', '.'));

/** The figures as they stand: each number, the unit after it, and whether a range joins it to the next. */
export function figuresIn(text, { listComma = false } = {}) {
  const digits = listComma ? /\d+(?:\.\d+)?/g : /\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:[.,]\d+)?/g;
  const join = listComma ? LIST_JOIN : RANGE_JOIN;
  const found = [...text.matchAll(digits)].map((m) => ({
    n: numberOf(m[0]),
    // A hyphen or en dash right after a digit joins a range ("9-30", "9–30"); elsewhere it may be a
    // minus ("–2 °C"), as the minus sign always is.
    minus: text[m.index - 1] === '−' || (/[-–]/.test(text[m.index - 1] ?? '') && !/\d/.test(text[m.index - 2] ?? '')),
    start: m.index,
    end: m.index + m[0].length,
  }));
  for (let i = found.length - 1; i >= 0; i--) {
    const f = found[i];
    const next = found[i + 1];
    f.unit = unitAfter(text.slice(f.end));
    f.joined = next !== undefined && join.test(text.slice(f.end, next.start));
    if (f.unit === null && f.joined) f.unit = next.unit;
  }
  return found;
}

export function quotedFigures(text, opts) {
  const figures = new Set();
  for (const { n, minus, unit } of figuresIn(text, opts)) {
    for (const signed of minus ? [n, -n] : [n]) figures.add(round(unit ? CONVERT[unit](signed) : signed));
  }
  return figures;
}

// A found quote proves only that its sentence is on the page, not that the value is the one the
// sentence gives: "lies at 30 metres" must not publish 45. A name has to be in its quote too, as whole
// words. Other fields have nothing to compare.
function valueStated(f, text, opts) {
  if (FIELDS.number.includes(f.field)) return quotedFigures(text, opts).has(round(f.value));
  if (FIELDS.name.includes(f.field)) return ` ${normalise(text)} `.includes(` ${normalise(f.value)} `);
  return true;
}

function numberError(field, value) {
  if (!Number.isFinite(value)) return 'must be a finite number';
  const { min, max, integer } = NUMBER_BOUNDS[field];
  const inRange = value >= min && (max === undefined || value <= max) && (!integer || Number.isInteger(value));
  if (inRange) return null;
  return `must be ${integer ? 'a whole number ' : ''}${max === undefined ? `${min} or more` : `from ${min} to ${max}`}`;
}

// Text of at most MAX_TEXT characters; a name also becomes the place's name exactly as it is written.
function textError(field, value) {
  if (typeof value !== 'string' || value.trim() === '') return 'must be a non-empty string';
  if (value.length > MAX_TEXT) return `must be at most ${MAX_TEXT} characters`;
  if (!FIELDS.name.includes(field)) return null;
  if (!/^\S+(?: \S+)*$/u.test(value)) return 'must be words with one plain space between them';
  if (INVISIBLE.test(value)) return 'must hold no invisible character';
  return normalise(value) === '' ? 'must hold a letter or a digit' : null;
}

/** What is wrong with a fact's value, or null. centre-check.mjs holds a centre's names, texts and depths to the same rules. */
export function valueError(field, value) {
  if (FIELDS.number.includes(field)) return numberError(field, value);
  if (field === 'best_months') return Number.isInteger(value) && value >= 1 && value <= 12 ? null : 'must be a month 1-12';
  if (VOCAB[field]) return VOCAB[field].includes(value) ? null : `must be one of ${VOCAB[field].join('/')}`;
  if (FIELDS.text.includes(field) || FIELDS.name.includes(field)) return textError(field, value);
  return 'has no value rule';
}

// Why the entry's name is wrong, as a name fact says it (#129). A translation of a right name is not
// among them: Big Reef for Büyük Resif is another name the place goes by, an alt_name.
export const NAME_REASONS = ['misspelling', 'placeholder', 'description', 'old_name', 'other_script'];

// The part of a place an entry's name gives after its last comma ("Ramon Mambru, Est"), or null.
// Neighbouring places differ only by it, so a corrected name keeps it (#129).
export function partOf(entryName) {
  if (typeof entryName !== 'string') return null;
  const at = entryName.lastIndexOf(',');
  if (at < 0) return null;
  const part = entryName.slice(at + 1).trim();
  return entryName.slice(0, at).trim() && normalise(part) ? part : null;
}

// Whether the name holds the part as whole words, accents and case aside.
function holdsPart(name, part) {
  const words = normalise(name).split(' ');
  const wanted = normalise(part).split(' ');
  return words.some((_, i) => wanted.every((w, j) => words[i + j] === w));
}

export function validateDraft(draft, entry) {
  if (!isObject(draft)) return ['the draft is not a JSON object'];
  const errors = [];
  if (draft.key !== entry.key) errors.push(`key "${draft.key}" does not match the queue entry "${entry.key}"`);
  if (typeof draft.identity_note !== 'string' || draft.identity_note.trim() === '') errors.push('identity_note must be a non-empty string');

  if (!Array.isArray(draft.review_notes)) errors.push('review_notes must be an array');
  else {
    draft.review_notes.forEach((note, i) => {
      if (!isObject(note) || !REVIEW_KINDS.includes(note.kind)) errors.push(`review_notes[${i}].kind must be one of ${REVIEW_KINDS.join('/')}`);
      else if (typeof note.note !== 'string' || note.note.trim() === '') errors.push(`review_notes[${i}].note must be a non-empty string`);
    });
  }

  const effort = draft.effort;
  if (!isObject(effort) || !['searches', 'pages_read', 'pages_unreadable'].every((k) => isCount(effort[k]))) {
    errors.push('effort needs non-negative integers searches, pages_read, pages_unreadable');
  } else if (effort.searches === 0) {
    // Seen when a run's searches are used up: the result looks like any other, mostly as an unclear place.
    errors.push('effort.searches is 0: a site nobody searched for is not researched. Search at least once and use what you find; never change the count alone. If the search is refused, run release.mjs');
  }

  const sourceNs = new Set();
  if (!Array.isArray(draft.sources)) errors.push('sources must be an array');
  else {
    draft.sources.forEach((s, i) => {
      const at = `sources[${i}]`;
      if (!isObject(s)) return errors.push(`${at} must be an object`);
      if (!Number.isInteger(s.n) || s.n < 1) errors.push(`${at}.n must be a positive integer`);
      else if (sourceNs.has(s.n)) errors.push(`${at}.n ${s.n} is used twice`);
      else sourceNs.add(s.n);
      if (typeof s.url !== 'string' || !/^https?:\/\/[^\s/]+/i.test(s.url)) errors.push(`${at}.url must be an http(s) URL`);
      else {
        // The pattern lets through what URL refuses (a port past 65535), and the check parses every URL.
        try {
          new URL(s.url);
        } catch {
          errors.push(`${at}.url is not a valid URL`);
        }
      }
      if (typeof s.title !== 'string') errors.push(`${at}.title must be a string`);
      if (typeof s.publisher !== 'string') errors.push(`${at}.publisher must be a string`);
      if (!SOURCE_KINDS.includes(s.kind)) errors.push(`${at}.kind must be one of ${SOURCE_KINDS.join('/')}`);
    });
  }

  if (!Array.isArray(draft.facts)) errors.push('facts must be an array');
  else {
    const ids = new Set();
    draft.facts.forEach((f, i) => {
      const at = `facts[${i}]`;
      if (!isObject(f)) return errors.push(`${at} must be an object`);
      if (typeof f.id !== 'string' || f.id === '') errors.push(`${at}.id must be a non-empty string`);
      else if (f.id.startsWith('osm')) errors.push(`${at}.id "${f.id}" must not start with "osm"`);
      else if (ids.has(f.id)) errors.push(`${at}.id "${f.id}" is used twice`);
      else ids.add(f.id);
      const known = Object.values(FIELDS).some((list) => list.includes(f.field));
      if (!known) errors.push(`${at}.field "${f.field}" is not a known field`);
      else {
        const problem = valueError(f.field, f.value);
        if (problem) errors.push(`${at}.value for ${f.field} ${problem}`);
        else if (f.field === 'name' && f.value === entry.name) errors.push(`${at}.value for name is the name the place has: record no name fact when it is right`);
        // A place goes by a name in Latin letters wherever one is known (#120).
        else if (f.field === 'name' && !inLatinLetters(f.value) && inLatinLetters(entry.name ?? '')) {
          errors.push(`${at}.value for name is not in Latin letters, and ${JSON.stringify(entry.name)} is: record it as an alt_name`);
        } else if (f.field === 'name' && partOf(entry.name) && !holdsPart(f.value, partOf(entry.name))) {
          errors.push(`${at}.value for name drops ${JSON.stringify(partOf(entry.name))}, the part ${JSON.stringify(entry.name)} names: record it as an alt_name`);
        }
      }
      if (f.field === 'name') {
        if (f.reason === 'translation') errors.push(`${at}.reason translation: a translation of a right name is an alt_name, not a name (an entry's name that is itself a translation nobody uses has reason description)`);
        else if (!NAME_REASONS.includes(f.reason)) errors.push(`${at}.reason for name must be one of ${NAME_REASONS.join('/')}`);
        else if (f.reason === 'other_script' && inLatinLetters(entry.name ?? '')) {
          errors.push(`${at}.reason other_script does not fit: ${JSON.stringify(entry.name)} is in Latin letters`);
        }
      } else if (f.reason !== undefined) errors.push(`${at}.reason is for a name fact only`);
      if (!SCOPES.includes(f.scope)) errors.push(`${at}.scope must be site or area`);
      else if (f.field === 'name' && f.scope !== 'site') errors.push(`${at}.scope for name must be site`);
      if (!sourceNs.has(f.source)) errors.push(`${at}.source ${f.source} is not one of the sources`);
      if (typeof f.evidence !== 'string' || f.evidence.trim() === '') errors.push(`${at}.evidence must be a non-empty string`);
      else if (countWords(f.evidence) > MAX_EVIDENCE_WORDS) errors.push(`${at}.evidence is longer than ${MAX_EVIDENCE_WORDS} words`);
      else if (VERDICT_FIELDS.includes(f.field) && countWords(f.evidence) < MIN_VERDICT_WORDS) {
        errors.push(`${at}.evidence for ${f.field} needs at least ${MIN_VERDICT_WORDS} words`);
      }
    });
    const names = new Set(draft.facts.filter((f) => isObject(f) && f.field === 'name').map((f) => f.value));
    if (names.size > 1) errors.push(`the name facts give ${names.size} different names: keep the one most sources use and record the others as alt_name`);
  }

  if (draft.positions !== undefined && !Array.isArray(draft.positions)) errors.push('positions must be an array');
  else {
    (draft.positions ?? []).forEach((p, i) => {
      const at = `positions[${i}]`;
      if (!isObject(p)) return errors.push(`${at} must be an object`);
      const isPlace = Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
      if (!isPlace) errors.push(`${at} needs lat and lon, in degrees`);
      if (!sourceNs.has(p.source)) errors.push(`${at}.source ${p.source} is not one of the sources`);
      if (typeof p.quote !== 'string' || p.quote.trim() === '') errors.push(`${at}.quote must be a non-empty string`);
      else if (countWords(p.quote) > MAX_EVIDENCE_WORDS) errors.push(`${at}.quote is longer than ${MAX_EVIDENCE_WORDS} words`);
      else if (positionsIn(p.quote).length === 0) {
        errors.push(`${at}.quote gives no position the check can read: quote the figures with their N or S and E or W, or their minus, as the page prints them, and where it prints them another way leave it out`);
      } else if (isPlace && !gives(p.quote, p)) errors.push(`${at} is not the one its quote gives: copy that one`);
    });
  }
  return errors;
}

// The OSM facts of a queue row become facts of their own, checked against the tags we hold.
function osmPart(entry, nextN, today) {
  if (entry.from_dive_links) return { source: null, facts: [] };
  const m = /^osm:([a-z]+)\/(\d+)$/.exec(entry.key);
  if (!m) return { source: null, facts: [] };
  const tags = entry.tags ?? {};
  const source = {
    n: nextN,
    kind: 'osm',
    url: `https://www.openstreetmap.org/${m[1]}/${m[2]}`,
    title: entry.name,
    publisher: 'OpenStreetMap',
    read_at: today,
  };
  // A tag holds what anyone typed (a year of 2206, say); a value the draft could not give is no fact.
  const facts = osmFacts(tags).filter((f) => valueError(f.field, f.value) === null).map((f, i) => {
    const eq = f.evidence.indexOf('=');
    const found = eq > 0 && tags[f.evidence.slice(0, eq)] === f.evidence.slice(eq + 1);
    return {
      id: `osm${i + 1}`,
      field: f.field,
      value: f.value,
      scope: 'site',
      source: nextN,
      evidence: f.evidence,
      evidence_check: found ? 'found' : 'not_found',
      // The tag's value is the quote; OSM lists with commas, as its own mapping reads them.
      stated: valueStated(f, eq > 0 ? f.evidence.slice(eq + 1) : '', { listComma: true }),
    };
  });
  return { source, facts };
}

/** Each source with the page it is read from, by its number: what the publishing rules judge. */
export async function checkSources(draft, pageOf, lists) {
  const pages = new Map();
  const readOnce = (url) => {
    if (!pages.has(url)) pages.set(url, pageOf(url));
    return pages.get(url);
  };
  const out = new Map();
  for (const s of draft.sources) {
    if (isListed(s.url, lists.blocked)) {
      out.set(s.n, { source: { ...s, kind: kindOf(s.url, s.kind, lists), final_url: null, read_at: null }, blocked: true, text: null, raw: null });
      continue;
    }
    const page = await readOnce(s.url);
    const readable = page && !page.unreadable;
    // The reader follows redirects, so the page may belong to another site than the URL says.
    const finalUrl = readable ? page.finalUrl ?? s.url : null;
    const kind = kindOf(finalUrl ?? s.url, kindOf(s.url, s.kind, lists), lists);
    const blocked = finalUrl !== null && isListed(finalUrl, lists.blocked);
    out.set(s.n, {
      source: { ...s, kind, final_url: finalUrl, read_at: readable ? page.readAt : null },
      blocked,
      text: readable && !blocked ? normalise(page.text) : null,
      raw: readable && !blocked ? page.text : null,
    });
  }
  return out;
}

// Only an exact match counts: a near match can be a changed number or a dropped "not", which would
// publish what the page does not say.
const lookFor = (quote, { blocked, text }) => {
  if (blocked || text === null) return 'unchecked';
  return quoteFound(quote, text) === 'exact' ? 'found' : 'not_found';
};

const groupKey = (f) => `${f.field}\u0000${JSON.stringify(typeof f.value === 'number' ? round(f.value) : f.value)}`;

export async function checkDraft({ draft, entry, pageOf, lists, today }) {
  const checkedSources = await checkSources(draft, pageOf, lists);
  const osm = osmPart(entry, Math.max(0, ...draft.sources.map((s) => s.n)) + 1, today);

  const facts = draft.facts.map((f) => {
    const info = checkedSources.get(f.source);
    const evidence_check = lookFor(f.evidence, info);
    // The name is published as it is written, and a found quote ignores accents: the page has to spell it so.
    const spelled = f.field !== 'name' || info.raw === null || spelledIn(f.value, info.raw);
    return { ...f, evidence_check, blocked: info.blocked, stated: valueStated(f, f.evidence) && spelled };
  });
  // Where the pages put the place (#236). Kept for the owner, who alone moves a pin: it decides nothing here.
  const positions = (draft.positions ?? [])
    .map(({ lat, lon, quote, source }) => ({ lat, lon, quote, info: checkedSources.get(source) }))
    .filter(({ info }) => !info.blocked)
    .map(({ info, ...p }) => {
      const evidence_check = info.raw === null ? 'unchecked' : hasPositionQuote(info.raw, p.quote) ? 'found' : 'not_found';
      return { ...p, url: info.source.final_url ?? info.source.url, evidence_check };
    });
  const sources = [...checkedSources.values()].map((i) => i.source);
  if (osm.source) sources.push(osm.source);
  const sourceOf = new Map(sources.map((s) => [s.n, s]));
  const all = [...facts, ...osm.facts.map((f) => ({ ...f, blocked: false }))];

  // Publishers and kinds of the found facts, per (field, value). A value its quote does not give
  // backs nothing, not even another directory's.
  const support = new Map();
  for (const f of all) {
    if (f.evidence_check !== 'found' || !f.stated) continue;
    const source = sourceOf.get(f.source);
    const key = groupKey(f);
    if (!support.has(key)) support.set(key, new Map());
    const kinds = support.get(key);
    const publisher = publisherOf(source);
    // A website that runs a listed directory stays one, so the rule cannot hang on fact order.
    if (kinds.get(publisher) !== 'directory') kinds.set(publisher, source.kind);
  }

  const decided = all.map(({ blocked, stated, ...f }) => {
    let unpublished_because = null;
    if (blocked) unpublished_because = 'blocked_source';
    else if (f.evidence_check === 'unchecked') unpublished_because = 'unchecked';
    else if (f.evidence_check === 'not_found') unpublished_because = 'not_found';
    else if (!stated) unpublished_because = 'value_not_in_quote';
    else {
      const publishers = support.get(groupKey(f));
      const direct = [...publishers.values()].some((kind) => kind !== 'directory');
      const ok = FIELDS.text.includes(f.field)
        ? sourceOf.get(f.source).kind !== 'directory'
        : direct || publishers.size >= 2;
      if (!ok) unpublished_because = 'single_directory';
    }
    return { ...f, published: unpublished_because === null, unpublished_because };
  });

  const published = decided.filter((f) => f.published);
  const { values, variants } = pickValues(published, sourceOf);
  const has = (field, value) => published.some((f) => f.field === field && f.value === value);
  const review_notes = [...draft.review_notes];

  let verdict = 'unclear';
  const yes = has('is_dive_site', 'yes');
  const no = has('is_dive_site', 'no');
  if (yes && no) {
    review_notes.push({ kind: 'conflict', note: 'Published sources both say this is and is not a dive site.' });
  } else if (yes || no) {
    // A pin or a name the sources dispute leaves the place unclear, whichever way they lean.
    const disputed = review_notes.some((n) => n.kind === 'position' || n.kind === 'name');
    verdict = disputed ? 'unclear' : yes ? 'verified' : 'no';
  }
  // The draft holds one name at most. It is only this place's name when nothing says the sources may
  // describe another place: a doubt about where or what it is, is a doubt about what it is called.
  const doubted = draft.review_notes.some((n) => ['identity', 'position', 'name'].includes(n.kind));
  values.name = doubted ? null : (published.find((f) => f.field === 'name')?.value ?? null);
  // A name nothing proves is for the admin to look at; the one the place has stands meanwhile.
  const names = decided.filter((f) => f.field === 'name');
  if (names.length > 0 && !names.some((f) => f.published)) {
    const why = [...new Set(names.map((f) => f.unpublished_because))].join(', ');
    review_notes.push({ kind: 'conflict', note: `Sources call this place "${names[0].value}", not "${entry.name}". That name is not published (${why}), so the one it has stands.` });
  }

  const notice = has('notice', 'prohibited') ? 'prohibited' : has('notice', 'sensitive') ? 'sensitive' : null;

  return {
    key: draft.key,
    entry,
    identity_note: draft.identity_note,
    review_notes,
    effort: draft.effort,
    sources,
    facts: decided,
    positions,
    values,
    variants,
    verdict,
    notice,
  };
}

// ---- CLI ------------------------------------------------------------------------------------

const USAGE = 'usage: node scripts/research/check.mjs <key> [--repo DIR]';

function readJson(file) {
  try {
    return { data: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (err) {
    return { error: err.code === 'ENOENT' ? `file not found: ${file}` : `cannot read ${file}: ${err.message}` };
  }
}

async function main(argv) {
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo') i++;
    else rest.push(argv[i]);
  }
  const key = rest.find((arg) => !arg.startsWith('--'));
  if (!key) {
    console.error(USAGE);
    return 2;
  }
  const fail = (errors) => {
    console.log(JSON.stringify({ key, errors }));
    return 1;
  };
  // The researcher reads one JSON line whatever happens; a stack trace would leave it guessing.
  try {
    return await checkSite(key, argv, fail);
  } catch (err) {
    return fail([`check failed: ${err.message}`]);
  }
}

async function checkSite(key, argv, fail) {
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const paths = repoPaths(repo);

  const entry = findEntry(repo, key);
  if (!entry) return fail([`${key} is not in the queue of ${repo}`]);

  const draftFile = path.join(paths.work, `${fileOf(key)}.draft.json`);
  const draft = readJson(draftFile);
  if (draft.error) return fail([draft.error]);
  const errors = validateDraft(draft.data, entry);
  if (errors.length) return fail(errors);

  const pageOf = async (url) => cachedPage(url, paths.cache) ?? readPage(url, { cacheDir: paths.cache });
  const today = new Date().toISOString().slice(0, 10);
  const checked = await checkDraft({ draft: draft.data, entry, pageOf, lists: loadDomainLists(), today });

  mkdirSync(paths.work, { recursive: true });
  const out = path.join(paths.work, `${fileOf(key)}.checked.json`);
  const temp = `${out}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(checked, null, 2) + '\n');
  renameSync(temp, out);

  const count = (check) => checked.facts.filter((f) => f.evidence_check === check).length;
  console.log(JSON.stringify({
    key,
    facts: checked.facts.length,
    found: count('found'),
    not_found: count('not_found'),
    unchecked: count('unchecked'),
    published: checked.facts.filter((f) => f.published).length,
    ...(checked.positions.length > 0
      ? { positions: checked.positions.length, positions_found: checked.positions.filter((p) => p.evidence_check === 'found').length }
      : {}),
    verdict: checked.verdict,
    pages_unreadable: draft.data.effort.pages_unreadable,
  }));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
