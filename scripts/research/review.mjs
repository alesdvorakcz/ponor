// What a person should look at in the research results before the catalogue takes them over (#109).
//
//   node scripts/research/review.mjs [--only reason,...] [--repo dir]
//
// It reads every result in sites/ and prints how many sites each reason lists, where the unclear ones
// lie together, and one block per site with what the decision needs. It decides nothing and changes no
// result. `--only` prints the blocks of some reasons, in the order they are named and each in the order
// that suits it: the farthest pin first, the bans by verdict. The output holds other people's sentences,
// so it stays out of this repo like the results do.
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { countryAt } from '../catalogue/country.mjs';
import { distanceKm } from '../catalogue/regions.mjs';
import { correctedFrom } from '../catalogue/values.mjs';
import { altNames, nameOf } from '../osm/map.mjs';
import { publisherOf } from './domains.mjs';
import { researchRepo } from './paths.mjs';
import { readResults } from './state.mjs';

/** Why a site is listed, in the order the blocks come. */
export const REASONS = [
  ['prohibited', 'a source says diving is banned here'],
  ['sensitive', 'a war grave, a memorial or human remains'],
  ['position', 'the sources put the place elsewhere, or the pin may hold minutes typed as decimals'],
  ['name', 'the sources use a name that may be another place'],
  ['identity', 'the researcher was not sure the pages describe this place'],
  ['disputed', 'published sources say both that it is a dive site and that it is not'],
  ['conflict', 'sources contradict each other'],
  ['no', 'the sources say it is not a dive site'],
  ['unclear', 'research could not confirm the place'],
  ['empty', 'no published fact'],
  ['renamed', "research gives another name than OpenStreetMap's"],
  ['duplicate', 'another place close by has a near-equal name, or one has the same Wikipedia or Wikidata tag'],
  ['same-name', 'another place in the area shows the same name'],
  ['one-publisher', 'one publisher alone says whether it is a dive site'],
  ['osm-note', "OpenStreetMap's own fixme or note"],
];
const ORDER = REASONS.map(([id]) => id);
const NOTE_KINDS = ['position', 'name', 'conflict'];
// A proposed region is a matter of its own, not of the place.
const isPrinted = ({ kind }) => kind !== 'region';
// A place shows one notice at most; both may be published, and then a ban wins (check.mjs).
const NOTICES = ['prohibited', 'sensitive'];

// Two pins of one place lie this close. An area's position is its middle, so it gets more.
const PIN_KM = 0.2;
const AREA_PIN_KM = 1;
// How far apart two places of one name are still one matter to settle.
const SAME_NAME_KM = 25;
const KM_PER_DEGREE = 111;
// How near a position in a quote or a note has to be to the pin read as minutes.
const MINUTES_KM = 1;
// Unclear places in one 1° cell worth a line of their own.
const MIN_CELL = 5;
const EXAMPLES = 3;

// Quotes and names come from strangers' pages: one line each, and no control character reaches the terminal.
const clean = (text) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').trim();
const sentences = (text) => text.split(/(?<=[.!?])\s+(?=\p{Lu})/u);
const at = (result) => ({ latitude: result.osm.lat, longitude: result.osm.lon });
const kmBetween = (a, b) => distanceKm(a, b.latitude, b.longitude);
const published = (result, field) => result.facts.filter((f) => f.published && (field === undefined || f.field === field));

// ---- names ----------------------------------------------------------------------------------

/** The name the catalogue shows for the place: research's when it corrects OSM's, else OSM's (#118, #120); null for none. */
const shownName = (result) =>
  correctedFrom(result) === undefined ? (nameOf(result.osm.tags) ?? result.osm.name ?? null) : result.compact.name;
const named = (name) => (name === null ? '(no name)' : clean(name));

const ARTICLES = new Set(['le', 'la', 'les', 'l', 'el', 'los', 'las', 'the', 'il', 'lo', 'gli', 'der', 'die', 'das']);

// Case, accents, punctuation and a leading article aside. Accents go from Latin and Greek letters only:
// elsewhere a mark can make another letter, as it does ババ from ハハ. Initials are one word, so the V of
// "M.V. Dania" or "M/V Dania" is not a five.
function fold(name) {
  const words = name
    .normalize('NFKD')
    .replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/(?<![\p{L}\p{N}])(\p{L})[./]\s?(?=\p{L}(?![\p{L}\p{N}]))/gu, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
    .split(' ');
  while (words.length > 1 && ARTICLES.has(words[0])) words.shift();
  return words.join(' ');
}

// What tells one of several places of a name from the next is a number or a side of the compass, and both
// are written in many ways: Exit 8 and Exit VIII, Nord and North, Nordost and North-East. Read here: digits,
// Roman numerals to XV, and the sides as words in English, German, French, Spanish and Italian. A letter
// alone (N, S) is no side. A lone I is a one, as in "Post I Jetty", so the "i" some languages have for "and"
// reads as one too, and such a name is not matched with the same one without it.
const SIDES = Object.entries({ north: 'north nord norte', south: 'south sud sur', east: 'east est este ost', west: 'west ouest oeste ovest' })
  .map(([side, words]) => [side, words.split(' ')]);
const SIDE_OF = new Map(SIDES.flatMap(([side, words]) => words.map((word) => [word, side])));
for (const [side, words] of SIDES.slice(0, 2)) {
  for (const [other, others] of SIDES.slice(2)) {
    // Spanish joins a shorter word: noreste, noroeste.
    for (const word of side === 'north' ? [...words, 'nor'] : words) for (const end of others) SIDE_OF.set(word + end, side + other);
  }
}
const SIDE_WORDS = new Set(SIDE_OF.values());
const ROMAN = new Map('i ii iii iv v vi vii viii ix x xi xii xiii xiv xv'.split(' ').map((word, i) => [word, String(i + 1)]));

// A folded name with its numbers and sides written one way.
const plain = (name) =>
  name
    .split(' ')
    .map((word) => SIDE_OF.get(word) ?? ROMAN.get(word) ?? word.replace(/(?<!\d)0+(?=\d)/g, ''))
    .join(' ')
    .replace(/(?<= |^)(north|south) (east|west)(?= |$)/g, '$1$2')
    .replace(/(\d) ([a-z])(?= |$)/g, '$1$2');

// `full` is the name folded and `plain` the same with its numbers and sides written one way; `base` is
// that without its part ("Rubis, Sud"), null when it names none.
function folded(name) {
  const part = /^(.*\S)\s*,\s+[^,]*$/.exec(name.trim());
  const full = fold(name);
  return { full, plain: plain(full), base: part === null ? null : plain(fold(part[1])) };
}

// Every name a place goes by, folded.
function foldedNames(result) {
  const { osm, compact } = result;
  const fromOsm = [osm.name ?? '', ...altNames(osm.tags)].flatMap((name) => name.split(';'));
  const research = [...published(result, 'name').map((f) => f.value), ...compact.alt_names];
  const names = [shownName(result) ?? '', ...fromOsm, ...research].map(folded).filter(({ full }) => full !== '');
  // By the base too: "Quairolle, Sud" and "Quairolle Sud" fold alike, and only the first names a part.
  return [...new Map(names.map((name) => [`${name.full}|${name.base}`, name])).values()];
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}

// The numbers and the sides in a plain name. A letter after a number is part of it (4a and 4b), unless it
// is the metres of a depth.
const telling = (name) => ({
  numbers: (name.match(/\d+(?:[a-ln-z](?!\p{L}))?/gu) ?? []).sort().join(' '),
  sides: name.split(' ').filter((word) => SIDE_WORDS.has(word)).sort().join(' '),
});
const differ = (a, b) => a !== '' && b !== '' && a !== b;

/** Whether two plain names may be one: a letter or so apart, or every word of one in the other. */
function nearEqual(a, b) {
  if (a === b) return true;
  const [x, y] = [telling(a), telling(b)];
  // A number only one of them has tells them apart too: "Reef 2" is not "Reef" but the next one.
  if (x.numbers !== y.numbers || differ(x.sides, y.sides)) return false;
  const [short, long] = [a.split(' '), b.split(' ')].sort((m, n) => m.length - n.length);
  // A side only one of them has does not: "Reef North" may be a part of "Reef".
  if (short.every((word) => long.includes(word)) && (short.length < long.length || long.every((word) => short.includes(word)))) return true;
  const length = Math.max(a.length, b.length);
  return x.sides === y.sides && Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= Math.max(1, Math.floor(length / 5));
}

// "Rubis, Sud" may be "Rubis", but it is not "Rubis, Nord".
const oneName = (a, b) =>
  nearEqual(a.plain, b.plain) ||
  (a.base !== null && b.base === null && nearEqual(a.base, b.plain)) ||
  (b.base !== null && a.base === null && nearEqual(b.base, a.plain));

// Two parts of one place by the names they show: the same base, or two sides or numbers of it.
const twoParts = (a, b) => {
  if (a.plain === b.plain) return false;
  const [x, y] = [telling(a.plain), telling(b.plain)];
  return (a.base !== null && a.base === b.base) || differ(x.numbers, y.numbers) || differ(x.sides, y.sides);
};

// ---- two places that may be one -------------------------------------------------------------

/** The articles and items the place's tags name, as `en:ss umbria` and `q42`. */
function articles(tags) {
  const ids = [];
  for (const [key, value] of Object.entries(tags)) {
    const [, kind, language] = /^(wikidata|wikipedia)(?::([a-z-]+))?$/.exec(key) ?? [];
    if (kind === undefined) continue;
    for (const one of value.split(';')) {
      const id = one.replace(/_/g, ' ').trim().toLowerCase();
      if (id !== '') ids.push(kind === 'wikipedia' && language !== undefined ? `${language}:${id}` : id);
    }
  }
  return new Set(ids);
}

const isArea = (result) => result.osm.id !== null && !result.osm.id.startsWith('node/');
// The catalogue shows no `no`, unless it is a ban (DESIGN.md §10).
const isHidden = (result) => result.verdict === 'no' && result.notice !== 'prohibited';

/** Each key's other places: `duplicate` ones, and those that only show the `same-name`. */
function neighbours(results) {
  const found = new Map(results.map((r) => [r.key, []]));
  const seen = new Set();
  const add = (a, b, reason, why) => {
    const id = [a.key, b.key].sort().join(' ');
    // Of two hidden places neither shows, so there is nothing to settle.
    if (seen.has(id) || (isHidden(a) && isHidden(b))) return;
    seen.add(id);
    const km = kmBetween(at(a), at(b));
    found.get(a.key).push({ other: b, reason, why, km });
    found.get(b.key).push({ other: a, reason, why, km });
  };

  const byArticle = new Map();
  for (const result of results) {
    for (const id of articles(result.osm.tags)) byArticle.set(id, [...(byArticle.get(id) ?? []), result]);
  }
  for (const [id, group] of byArticle) {
    group.forEach((a, i) => group.slice(i + 1).forEach((b) => add(a, b, 'duplicate', `both tagged ${id}`)));
  }

  const places = results
    .map((result) => ({ result, names: foldedNames(result), shown: folded(shownName(result) ?? '') }))
    .sort((a, b) => a.result.osm.lat - b.result.osm.lat);
  for (const [i, a] of places.entries()) {
    for (let j = i + 1; j < places.length; j++) {
      const b = places[j];
      if ((b.result.osm.lat - a.result.osm.lat) * KM_PER_DEGREE > SAME_NAME_KM) break;
      const km = kmBetween(at(a.result), at(b.result));
      const close = km <= (isArea(a.result) || isArea(b.result) ? AREA_PIN_KM : PIN_KM);
      const same = a.shown.full !== '' && a.shown.full === b.shown.full;
      if (close && !twoParts(a.shown, b.shown) && a.names.some((x) => b.names.some((y) => oneName(x, y)))) {
        add(a.result, b.result, 'duplicate', same ? 'the same name' : 'near-equal names');
      } else if (same && km <= SAME_NAME_KM) {
        add(a.result, b.result, 'same-name');
      }
    }
  }
  for (const list of found.values()) list.sort((x, y) => x.km - y.km);
  return found;
}

// ---- positions ------------------------------------------------------------------------------

// Of a range, "3 to 5 km", this reads the far end, the one that has the unit.
const DISTANCE = String.raw`(\d+(?:,\d{3})*(?:\.\d+)?)\s*(km|kilomet(?:re|er)s?|m|met(?:re|er)s?|nautical miles?|nmi|NM|miles?|mi)(?![\p{L}\p{N}])`;
const OF_PIN = String.raw`(?:\s+[\p{L}-]+){0,6}?\s+of\s+(?:(?:the|this)\s+(?:(?:OSM|OpenStreetMap)\s+)?|(?:OSM|OpenStreetMap)[’']s\s+)pin\b`;

const unitKm = (unit) => {
  if (/^(?:nautical|nmi|NM)/.test(unit)) return 1.852;
  if (/^mi/.test(unit)) return 1.609;
  return unit.startsWith('k') ? 1 : 0.001;
};

const longestKm = (text, pattern) => {
  const all = [...text.matchAll(new RegExp(pattern, 'gu'))].map(
    ([, figure, unit]) => Number(figure.replaceAll(',', '')) * unitKm(unit),
  );
  return all.length === 0 ? null : Math.round(Math.max(...all) * 100) / 100;
};

/**
 * How far a position note says the pin is off, in kilometres, or null when it gives no distance. A note
 * holds other distances too ("100 km south of the town"), so one that is so far "of the pin" wins, then
 * the longest in the sentences about the pin, then the longest of all. "From the pin" does not win: it is
 * said of the place next door as often. The longest, because a note read too far up the list costs a
 * look, and one too far down is missed. It sorts the notes and measures nothing.
 */
export function noteDistanceKm(note) {
  const aboutPin = sentences(note).filter((sentence) => /\bpin\b/.test(sentence)).join('\n');
  return longestKm(note, DISTANCE + OF_PIN) ?? longestKm(aboutPin, DISTANCE) ?? longestKm(note, DISTANCE);
}

// Degrees, then minutes and seconds if any, with or without their signs: 52 20 31, 52° 20' 30.6", 52.34.
const SIGN = String.raw`(?:\s*(?:°|º|deg|min|sec|''|['′’"″”])\s*|\s+)`;
const PART = String.raw`(\d{1,2}(?:\.\d+)?)`;
const ANGLE = String.raw`(?<![\d.])(\d{1,3}(?:\.\d+)?)(?:${SIGN}${PART})?(?:${SIGN}${PART})?${SIGN}?`;
const AFTER = new RegExp(String.raw`${ANGLE}([NS])\b[\s,;/]*${ANGLE}([EW])\b`, 'gu');
const BEFORE = new RegExp(String.raw`\b([NS])\s?${ANGLE}[\s,;/]*\b([EW])\s?${ANGLE}`, 'gu');
const DECIMAL = /(?<![\d.])(-?\d{1,2}\.\d{2,})\s*,\s*(-?\d{1,3}\.\d{2,})(?!\d|\.\d)/gu;

const degrees = (side, whole, minutes = '0', seconds = '0') => {
  if (Number(minutes) >= 60 || Number(seconds) >= 60) return NaN;
  const value = Number(whole) + Number(minutes) / 60 + Number(seconds) / 3600;
  return side === 'S' || side === 'W' ? -value : value;
};

/** The positions a text gives, in any of the ways pages write them. */
export function positionsIn(text) {
  const found = [];
  const take = (pattern, read) => {
    text = text.replace(pattern, (...match) => {
      const [latitude, longitude] = read(match);
      if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) found.push({ latitude, longitude });
      // Read once: "52 20 N 5 15 W 35 m" is not also a position that starts at its N.
      return ' | ';
    });
  };
  take(AFTER, ([, a, b, c, ns, d, e, f, ew]) => [degrees(ns, a, b, c), degrees(ew, d, e, f)]);
  take(BEFORE, ([, ns, a, b, c, ew, d, e, f]) => [degrees(ns, a, b, c), degrees(ew, d, e, f)]);
  take(DECIMAL, ([, latitude, longitude]) => [Number(latitude), Number(longitude)]);
  return found;
}

/** The pin with its decimals taken for minutes (52.2051 for 52° 20.51'), or null when they cannot be. */
function readAsMinutes({ latitude, longitude }) {
  const read = (value) => {
    const whole = Math.trunc(Math.abs(value));
    const minutes = (Math.abs(value) - whole) * 100;
    return minutes < 60 ? Math.sign(value) * (whole + minutes / 60) : null;
  };
  const [lat, lon] = [read(latitude), read(longitude)];
  return lat === null || lon === null ? null : { latitude: lat, longitude: lon };
}

/**
 * Where the pin lies read as minutes, when that is another place and positions have it there, within 1 km
 * and nearer than the pin itself: those in the sources' quotes, else those in the review notes the block
 * prints. A note may do this very sum, which proves nothing, and no word tells it from a source's position.
 * So the distance of each is given (the sum's is 0 m, or more when the note rounds it), and a person reads
 * the note beside it.
 */
function minutesPin(result) {
  const pin = at(result);
  const read = readAsMinutes(pin);
  if (read === null || kmBetween(pin, read) <= MINUTES_KM) return null;
  const quotes = result.facts.filter((f) => f.evidence_check === 'found').map((f) => f.evidence);
  const notes = result.review_notes.filter(isPrinted).map(({ note }) => note);
  for (const [from, texts] of [['the sources', quotes], ['a review note', notes]]) {
    const near = texts
      .flatMap(positionsIn)
      .filter((position) => kmBetween(read, position) < kmBetween(pin, position))
      .map((position) => kmBetween(read, position))
      .filter((km) => km <= MINUTES_KM);
    if (near.length > 0) return { ...read, near: near.sort((a, b) => a - b), from, pinKm: kmBetween(pin, read) };
  }
  return null;
}

// ---- one site -------------------------------------------------------------------------------

const publishers = (facts) => new Set(facts.filter((f) => f.source.kind !== 'osm').map((f) => publisherOf(f.source)));

const osmNotes = (tags) => Object.entries(tags).filter(([key]) => /^(?:fixme|note)(?:\d*|:.*)$/i.test(key));

/**
 * The researcher's account of how the pages were tied to the place, and the notes that raise something.
 * `finish.mjs` puts the account first, as an identity note, so only an identity note after it is a doubt.
 */
const splitNotes = (notes) => {
  const [first, ...rest] = notes;
  return first?.kind === 'identity' ? { account: first.note, notes: rest } : { account: null, notes };
};

function reviewOne(result, others) {
  const { account, notes } = splitNotes(result.review_notes);
  const says = published(result, 'is_dive_site');
  const old = correctedFrom(result);
  const names = published(result, 'name');
  const shown = shownName(result);
  const entry = {
    key: result.key,
    name: named(shown),
    notices: NOTICES.filter((value) => result.notice === value || published(result, 'notice').some((f) => f.value === value)),
    result,
    account,
    notes: notes.filter(isPrinted),
    others,
    minutes: minutesPin(result),
    osmNotes: osmNotes(result.osm.tags),
    rename: old === undefined ? null : { old, facts: names.filter((f) => f.value === result.compact.name) },
    // A published name the place does not go by, as a doubt about the place holds it back (check.mjs).
    unusedNames: names.filter((f) => ![shown ?? '', ...result.compact.alt_names].some((name) => fold(name) === fold(f.value))),
    says,
  };
  const distances = entry.notes.filter((note) => note.kind === 'position').map((note) => noteDistanceKm(note.note) ?? -1);
  entry.offKm = Math.max(-1, entry.minutes?.pinKm ?? -1, ...distances);
  const holds = {
    ...Object.fromEntries(NOTICES.map((value) => [value, entry.notices.includes(value)])),
    ...Object.fromEntries([...NOTE_KINDS, 'identity'].map((kind) => [kind, entry.notes.some((note) => note.kind === kind)])),
    disputed: ['yes', 'no'].every((value) => says.some((f) => f.value === value)),
    no: result.verdict === 'no',
    unclear: result.verdict === 'unclear',
    empty: published(result).length === 0,
    renamed: entry.rename !== null,
    duplicate: others.some((o) => o.reason === 'duplicate'),
    'same-name': others.some((o) => o.reason === 'same-name'),
    'one-publisher': says.length > 0 && publishers(says).size <= 1,
    'osm-note': entry.osmNotes.length > 0,
  };
  holds.position ||= entry.minutes !== null;
  entry.reasons = ORDER.filter((id) => holds[id]);
  return entry;
}

// ---- the whole list -------------------------------------------------------------------------

const cellOf = (result) => [Math.floor(result.osm.lat), Math.floor(result.osm.lon)];
const renameReason = (entry) => entry.rename.facts.find((f) => f.reason)?.reason ?? 'no reason recorded';

/** Unclear places by 1° cells: hardly any result has a region, and a cluster is often one mapper's names. */
function unclearAreas(results) {
  const cells = new Map();
  for (const result of results) {
    if (result.verdict !== 'unclear') continue;
    const [latitude, longitude] = cellOf(result);
    const id = `${latitude} ${longitude}`;
    if (!cells.has(id)) cells.set(id, { latitude, longitude, count: 0, countries: new Set(), names: [] });
    const cell = cells.get(id);
    cell.count += 1;
    cell.names.push(named(shownName(result)));
    const country = countryAt(result.osm.lat, result.osm.lon);
    if (country !== null) cell.countries.add(country);
  }
  return [...cells.values()].sort((a, b) => b.count - a.count || a.latitude - b.latitude || a.longitude - b.longitude);
}

const tally = (values) => {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
// What a reason's count is made of, where one decision settles a whole part of it.
const SPLITS = {
  prohibited: (entry) => entry.result.verdict,
  no: (entry) => (entry.result.notice === 'prohibited' ? 'a ban' : 'not a dive site'),
  renamed: renameReason,
};

/** Every site a person should look at, with its reasons, and the counts. */
export function review(results) {
  const others = neighbours(results);
  const entries = results.map((result) => reviewOne(result, others.get(result.key))).filter((entry) => entry.reasons.length > 0);
  const counts = REASONS.map(([reason, says]) => {
    const own = entries.filter((entry) => entry.reasons.includes(reason));
    const split = SPLITS[reason] === undefined ? [] : tally(own.map(SPLITS[reason]));
    return { reason, says, count: own.length, split };
  });
  const verdicts = { verified: 0, unclear: 0, no: 0 };
  for (const { verdict } of results) verdicts[verdict] += 1;
  return { total: results.length, verdicts, counts, areas: unclearAreas(results), entries };
}

// Neighbours together, so that one look at a map serves them all.
const byPlace = (a, b) => {
  const [[aLat, aLon], [bLat, bLon]] = [cellOf(a.result), cellOf(b.result)];
  return aLat - bLat || aLon - bLon || a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
};
const SORTS = {
  prohibited: (a, b) => b.result.verdict.localeCompare(a.result.verdict),
  position: (a, b) => b.offKm - a.offKm,
  renamed: (a, b) => renameReason(a).localeCompare(renameReason(b)),
};

function inOrder(entries, only) {
  const leading = (entry) => only.find((reason) => entry.reasons.includes(reason));
  return entries
    .filter((entry) => leading(entry) !== undefined)
    .sort((a, b) => {
      const [x, y] = [leading(a), leading(b)];
      return only.indexOf(x) - only.indexOf(y) || SORTS[x]?.(a, b) || byPlace(a, b);
    });
}

// ---- print ----------------------------------------------------------------------------------

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const distance = (km) => (km < 0.9995 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);
const quote = (f) => `"${clean(f.evidence)}" (${publisherOf(f.source)})`;

function block(entry) {
  const { result, says } = entry;
  const country = countryAt(result.osm.lat, result.osm.lon);
  const head = [entry.name, entry.key, result.verdict, `${result.osm.lat}, ${result.osm.lon}`, ...(country === null ? [] : [country])];
  const lines = [entry.reasons.join(', '), ...(result.osm.id === null ? [] : [`https://www.openstreetmap.org/${result.osm.id}`])];

  for (const value of entry.notices) {
    const text = value === result.notice ? (result.details.notice_text?.text ?? 'no sentence') : `published too, but the place shows its ${result.notice} notice`;
    lines.push(`${value}: ${clean(text)}`);
    for (const f of published(result, 'notice')) if (f.value === value) lines.push(`  ${quote(f)}`);
  }
  for (const { kind, note } of entry.notes) {
    const km = kind === 'position' ? noteDistanceKm(note) : null;
    lines.push(`${kind} note${km === null ? '' : ` (about ${distance(km)})`}: ${clean(note)}`);
  }
  if (entry.minutes !== null) {
    const { latitude, longitude, near, from } = entry.minutes;
    const apart = [...new Set(near.map(distance))].join(', ');
    lines.push(`pin: its decimals read as minutes give ${latitude.toFixed(4)}, ${longitude.toFixed(4)}; positions in ${from} are ${apart} from there`);
  }
  for (const f of says) {
    if (f.value === 'no') lines.push(`not a dive site: ${quote(f)}`);
    else if (entry.reasons.includes('disputed')) lines.push(`a dive site: ${quote(f)}`);
  }
  if (entry.rename !== null) {
    const quotes = entry.rename.facts.map(quote).join('; ');
    lines.push(`renamed: ${named(entry.rename.old)} → ${entry.name} (${renameReason(entry)}): ${quotes}`);
  }
  for (const f of entry.unusedNames) lines.push(`name in the sources, not used: ${clean(f.value)}: ${quote(f)}`);
  for (const { other, reason, why, km } of entry.others) {
    const place = [named(shownName(other)), other.key, other.verdict, distance(km)].join(' · ');
    lines.push(reason === 'duplicate' ? `possible duplicate: ${place} (${clean(why)})` : `same name: ${place}`);
  }
  for (const [key, value] of entry.osmNotes) lines.push(`OSM ${clean(key)}: ${clean(value)}`);
  if (entry.account !== null) lines.push(`account: ${clean(entry.account)}`);
  const facts = published(result).filter((f) => f.source.kind !== 'osm');
  if (facts.length > 0) {
    lines.push(`publishers: ${publishers(facts).size} behind ${plural(facts.length, 'published fact')}, ${publishers(says).size} for is_dive_site`);
  }
  return [head.join(' · '), ...lines.map((line) => `  ${line}`)].join('\n');
}

function areaLines(areas) {
  const big = areas.filter((area) => area.count >= MIN_CELL);
  const rest = areas.filter((area) => area.count < MIN_CELL).reduce((sum, area) => sum + area.count, 0);
  const rows = big.map(({ latitude, longitude, count, countries, names }) => {
    const examples = names.slice(0, EXAMPLES).join(', ');
    const where = `${latitude}..${latitude + 1}, ${longitude}..${longitude + 1}`;
    return `${String(count).padStart(6)}  ${where.padEnd(20)} ${[...countries].join(' ').padEnd(5)} ${examples}${names.length > EXAMPLES ? ', …' : ''}`;
  });
  return rows.length === 0 ? [] : [`Unclear places by 1° of latitude and longitude, where there are ${MIN_CELL} or more (${rest} lie elsewhere):`, ...rows, ''];
}

/** The list as text: the counts, the unclear areas, and the blocks that have one of the `only` reasons, in its order. */
export function report({ total, verdicts, counts, areas, entries }, only = ORDER) {
  const width = Math.max(...ORDER.map((id) => id.length));
  const { verified, unclear, no } = verdicts;
  const out = [`${plural(total, 'result')}: ${verified} verified, ${unclear} unclear, ${no} no. ${entries.length} to look at.`, ''];
  for (const { reason, says, count, split } of counts) {
    const parts = split.length === 0 ? '' : ` (${split.map(([what, some]) => `${some} ${what}`).join(', ')})`;
    out.push(`${String(count).padStart(6)}  ${reason.padEnd(width)}  ${says}${parts}`);
  }
  out.push('', ...areaLines(areas));
  for (const entry of inOrder(entries, only)) out.push(block(entry), '');
  return out.join('\n').trimEnd();
}

function main(argv) {
  let options;
  try {
    options = parseArgs({ args: argv, options: { only: { type: 'string' }, repo: { type: 'string' } } }).values;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const only = options.only?.split(',').map((id) => id.trim()) ?? ORDER;
  if (only.some((id) => !ORDER.includes(id))) {
    console.error(`--only takes one or more of: ${ORDER.join(', ')}`);
    return 1;
  }
  const repo = researchRepo({ argv: options.repo === undefined ? [] : ['--repo', options.repo], env: process.env, cwd: process.cwd() });
  const results = readResults(repo);
  console.log(results.length === 0 ? 'No results yet.' : report(review(results), only));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
