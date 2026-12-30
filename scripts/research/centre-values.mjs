// What a dive centre's facts may say, and when two of them are the same (#235). A website writes a phone
// number, an address or a link in its own way, so each is compared by what it means: a number by its
// digits, a link by its host and path, the rest without case, accents, punctuation and spacing.
import { altNames } from '../osm/map.mjs';
import { websitesIn } from './centre-queue.mjs';
import { hostOf, tenantOf } from './domains.mjs';
import { fold } from './names.mjs';
import { normalise } from './text.mjs';

/** The closed sets of DESIGN.md §6, as src/domain/types.ts has them (a test keeps the two equal). */
export const SERVICES = ['air', 'nitrox', 'trimix', 'rental', 'courses', 'boat', 'shore', 'repair'];
export const AGENCIES = ['padi', 'ssi', 'cmas', 'naui', 'sdi_tdi', 'raid', 'gue', 'bsac', 'iantd', 'other'];

/** One fact holds one value; a set has a fact for each of its members. */
export const CENTRE_FIELDS = ['name', 'website', 'phone', 'email', 'address', 'opening_hours', 'services', 'agencies', 'about'];
const SETS = ['services', 'agencies'];

// ---- phones ---------------------------------------------------------------------------------

const MIN_DIGITS = 6;
// The calling codes of one and of two digits; every other has three.
const COUNTRY_CODE = /^(?:[17]|20|27|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\d{3})/;

// The digits a number is known by: whole, and without its country code. "(0)" is dialled only at home.
function phoneForms(text) {
  const bare = text.replace(/\(0\)/g, '');
  const digits = bare.replace(/\D/g, '');
  const international = /^\s*(?:\+|00)/.test(bare);
  const whole = digits.replace(/^0+/, '');
  const forms = international ? [whole, whole.replace(COUNTRY_CODE, '').replace(/^0+/, '')] : [whole];
  return forms.filter((form) => form.length >= MIN_DIGITS);
}

const isInternational = (text) => /^\s*(?:\+|00)/.test(text);

export function samePhone(a, b) {
  const [x, y] = [phoneForms(a), phoneForms(b)];
  if (x.length === 0 || y.length === 0) return false;
  // Two full numbers are compared whole, or one country's would be another's.
  if (isInternational(a) && isInternational(b)) return x[0] === y[0];
  return x.some((form) => y.includes(form));
}

// The digits of one number at most: an international one's by its standard, and one printed with no code.
const LONGEST = { international: 15, national: 12 };
// A line of more digits is a table, not a list of numbers. The page decides how long its lines are.
const MAX_STRETCH = 400;
// Digits beside a number that are no part of it: times and round-the-clock hours.
const NOT_PHONE = /\d{1,2}:\d{2}|\b24\s?\/\s?7\b|\b\d{1,2}\s?h\b/g;

/**
 * The digits a text prints, as stretches that may be one number or several side by side: each with its
 * groups (`[051, 123, 456]`) and whether it starts with a country code. A line, a word and any mark but
 * those numbers are written with end a stretch, and a plus starts one.
 */
function stretches(text) {
  const found = [];
  for (const line of text.split('\n')) {
    let open = null;
    let plus = false;
    for (const [part] of line.replace(/\(0\)/g, ' ').replace(NOT_PHONE, '|').matchAll(/\+|\d+|[^\d+]+/g)) {
      if (part === '+') {
        open = null;
        plus = true;
      } else if (/\d/.test(part)) {
        if (open === null) {
          const code = plus || /^00[1-9]/.test(part);
          open = { international: code, groups: [] };
          found.push(open);
          open.groups.push(plus || !code ? part : part.slice(2));
        } else open.groups.push(part);
        plus = false;
      } else if (!/^[\s()./‐-―-]*$/.test(part)) {
        open = null;
        plus = false;
      }
    }
  }
  return found;
}

const noZeros = (digits) => digits.replace(/^0+/, '');

const total = (lengths) => lengths.reduce((sum, length) => sum + length, 0);
// Where each of some groups ends: 2, 5, 8 for 23 555 680.
const ends = (lengths) => lengths.map((_, i) => total(lengths.slice(0, i + 1)));

/**
 * Whether a text prints the number, whole: with a digit dropped or another country's code it is another
 * number. A page may give no code where the value has one, and a leading 0 is dialled only at home. Two
 * numbers side by side, also with nothing between them, are each found when together they are too long to
 * be one.
 */
export function phoneIn(value, text) {
  const [mine] = stretches(value);
  if (mine === undefined) return false;
  const whole = mine.groups.join('');
  const code = mine.international ? (COUNTRY_CODE.exec(whole)?.[0] ?? '') : '';
  const digits = noZeros(whole.slice(code.length));
  if (digits.length < MIN_DIGITS) return false;
  // How the value is grouped without its code, to find it where a page runs two numbers together.
  const shape = (code === '' ? mine.groups : mine.groups[0] === code ? mine.groups.slice(1) : []).map((group) => group.length);
  const size = total(shape);

  return stretches(text).some(({ international, groups }) => {
    const all = groups.join('');
    if (all.length > MAX_STRETCH) return false;
    const edges = new Set([0, ...ends(groups.map((group) => group.length))]);
    const isLong = all.length > (international ? LONGEST.international : LONGEST.national);
    const isRest = (length) => length === 0 || (isLong && length >= MIN_DIGITS);
    // Right after the value's own code; at the start of a stretch, unless that is a code the value has not;
    // after another number; or at a 0, which starts a number after a house number.
    const mayStart = (at) =>
      edges.has(at) &&
      ((code !== '' && at === code.length && all.startsWith(code)) || (at === 0 ? !international || code === '' : isRest(at) || (!international && all[at] === '0')));
    const mayEnd = (at) => edges.has(at) && isRest(all.length - at);
    // Run together, two numbers share a group of digits. Both have to be written the same way, or a number
    // with a digit dropped would pass for the first of two.
    const isWritten = (at) => size > 0 && at >= 0 && at + size <= all.length && [...edges].filter((edge) => edge > at && edge < at + size).join() === ends(shape).slice(0, -1).map((step) => at + step).join();
    const startsAt = (at) => (edges.has(at) ? mayStart(at) : isLong && isWritten(at) && isWritten(at - size) && startsAt(at - size));
    const endsAt = (at) => (edges.has(at) ? mayEnd(at) : isLong && isWritten(at - size) && isWritten(at) && endsAt(at + size));

    for (let at = all.indexOf(digits); at >= 0; at = all.indexOf(digits, at + 1)) {
      // The zeros before it are the number's too.
      for (let start = at; ; start--) {
        if (startsAt(start) && endsAt(at + digits.length)) return true;
        if (all[start - 1] !== '0') break;
      }
    }
    return false;
  });
}

// ---- agencies -------------------------------------------------------------------------------

// What each is called, in letters and in full.
const AGENCY_NAMES = {
  padi: ['padi', 'professional association of diving instructors'],
  ssi: ['ssi', 'scuba schools international'],
  cmas: ['cmas', 'confederation mondiale des activites subaquatiques'],
  naui: ['naui', 'national association of underwater instructors'],
  sdi_tdi: ['sdi', 'tdi', 'scuba diving international', 'technical diving international'],
  raid: ['raid', 'rebreather association of international divers'],
  gue: ['gue', 'global underwater explorers'],
  bsac: ['bsac', 'british sub aqua club'],
  iantd: ['iantd', 'international association of nitrox and technical divers'],
};

/**
 * Whether a quote names the agency; what `other` stands for has a name we do not know. Only a Latin letter
 * makes it a part of a longer word: Japanese and Thai write on right after it, with no space.
 */
export const agencyIn = (value, quote) =>
  value === 'other' || AGENCY_NAMES[value].some((name) => new RegExp(`(?<!\\p{Script=Latin})${name}(?!\\p{Script=Latin})`, 'u').test(normalise(quote)));

// ---- addresses on the web -------------------------------------------------------------------

// Only what a pattern reads as more than itself: with the `u` flag an escaped hyphen is an error.
const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

export const emailIn = (value, text) =>
  new RegExp(`(?<![\\p{L}\\p{N}._%+-])${escaped(value.toLowerCase())}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`, 'u').test(text.toLowerCase());

/** A web address by its host and path: the scheme, `www.`, a query and a last slash tell no two websites apart. */
export const urlKey = (url) => `${hostOf(url)}${new URL(url).pathname.replace(/\/+$/, '')}`;

// An address as pages print it, with or without its scheme and `www.`, and never as a part of a longer one.
const printed = (address, text) =>
  new RegExp(`(?<![\\p{L}\\p{N}-])(?<!(?<!www)\\.)${escaped(address)}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`, 'u').test(text.toLowerCase());

/** Whether a text prints a web address, its path included. */
export const urlIn = (value, text) => printed(urlKey(value).toLowerCase(), text);

/** Whether a website is the one a page is on, or its host is printed there. */
export function websiteIn(value, text, pageUrls, shared) {
  const mine = tenantOf(value, shared);
  // The same website, not only the same host: a host may hold many customers' pages.
  if (pageUrls.some((url) => hostOf(url) === hostOf(value) && tenantOf(url, shared) === mine)) return true;
  return printed(mine.includes('/') ? mine : hostOf(value), text);
}

// ---- against what we hold -------------------------------------------------------------------

const several = (value) => value.split(';').map((one) => one.trim()).filter(Boolean);
const HELD_AS = {
  website: { split: websitesIn, same: (a, b) => urlKey(a) === urlKey(b) },
  phone: { split: (value) => value.split(/[;,]/).map((one) => one.trim()).filter(Boolean), same: samePhone },
  email: { split: several, same: (a, b) => a.toLowerCase() === b.toLowerCase() },
  address: { split: (value) => [value], same: (a, b) => normalise(a) === normalise(b) },
  opening_hours: { split: (value) => [value], same: (a, b) => normalise(a) === normalise(b) },
};

/**
 * What the published facts say otherwise than the entry we hold: `{ field, ours, theirs }`. A field with
 * several values contradicts nothing when one of them is ours. For a set it is a member ours lacks: a page
 * that is silent on a service does not deny it. Nothing is replaced, a person looks (#235).
 */
export function contradictions(entry, facts) {
  const held = entry.held ?? {};
  const valuesOf = (field) => [...new Set(facts.filter((f) => f.field === field).map((f) => f.value))];
  const found = [];
  const names = [entry.name, ...altNames(entry.tags ?? {})].map(fold);
  const otherNames = valuesOf('name').filter((name) => !names.includes(fold(name)));
  if (otherNames.length > 0) found.push({ field: 'name', ours: entry.name, theirs: otherNames.join('; ') });
  for (const [field, { split, same }] of Object.entries(HELD_AS)) {
    const theirs = valuesOf(field);
    if (held[field] === undefined || theirs.length === 0) continue;
    const ours = split(held[field]);
    if (!theirs.some((value) => ours.some((mine) => same(mine, value)))) found.push({ field, ours: held[field], theirs: theirs.join('; ') });
  }
  for (const field of SETS) {
    const theirs = valuesOf(field);
    if (held[field] !== undefined && theirs.some((value) => !held[field].includes(value))) found.push({ field, ours: held[field], theirs });
  }
  return found;
}
