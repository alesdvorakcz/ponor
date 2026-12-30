// What a dive centre's facts may say, and when two of them are the same (#235). A website writes a phone
// number, an address or a link in its own way, so each is compared by what it means: a number by its
// digits, a link by its host and path, the rest without case, accents, punctuation and spacing.
import { altNames } from '../osm/map.mjs';
import { websitesIn } from './centre-queue.mjs';
import { hostOf } from './domains.mjs';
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

/** Whether a text prints the number. Two numbers may stand side by side there, so it may be a part of the digits. */
export function phoneIn(value, text) {
  const forms = phoneForms(value);
  return [...text.matchAll(/\+?\(?\d[\d\s()./–-]*\d/g)].some(([run]) => {
    const digits = run.replace(/\(0\)/g, '').replace(/\D/g, '');
    return forms.some((form) => digits.includes(form));
  });
}

// ---- addresses on the web -------------------------------------------------------------------

const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');

export const emailIn = (value, text) =>
  new RegExp(`(?<![\\p{L}\\p{N}._%+-])${escaped(value.toLowerCase())}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`, 'u').test(text.toLowerCase());

/** A web address by its host and path: the scheme, `www.`, a query and a last slash tell no two websites apart. */
export const urlKey = (url) => `${hostOf(url)}${new URL(url).pathname.replace(/\/+$/, '')}`;

/** Whether a website is the one a page is on, or its address is printed there. */
export function websiteIn(value, text, pageUrls) {
  const host = hostOf(value);
  if (pageUrls.some((url) => hostOf(url) === host)) return true;
  return new RegExp(`(?<![\\p{L}\\p{N}-])(?<!(?<!www)\\.)${escaped(host)}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`, 'u').test(text.toLowerCase());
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
