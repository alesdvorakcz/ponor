// Whether two names may be one place's (#109). The lists of what to look at (review.mjs) and the places
// that wait for a position (places.mjs, #235) both rest on it.

const ARTICLES = new Set(['le', 'la', 'les', 'l', 'el', 'los', 'las', 'the', 'il', 'lo', 'gli', 'der', 'die', 'das']);

// Case, accents, punctuation and a leading article aside. Accents go from Latin and Greek letters only:
// elsewhere a mark can make another letter, as it does ババ from ハハ. Initials are one word, so the V of
// "M.V. Dania" or "M/V Dania" is not a five.
export function fold(name) {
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
export function folded(name) {
  const part = /^(.*\S)\s*,\s+[^,]*$/.exec(name.trim());
  const full = fold(name);
  return { full, plain: plain(full), base: part === null ? null : plain(fold(part[1])) };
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
export const oneName = (a, b) =>
  nearEqual(a.plain, b.plain) ||
  (a.base !== null && b.base === null && nearEqual(a.base, b.plain)) ||
  (b.base !== null && a.base === null && nearEqual(b.base, a.plain));

// Two parts of one place by the names they show: the same base, or two sides or numbers of it.
export const twoParts = (a, b) => {
  if (a.plain === b.plain) return false;
  const [x, y] = [telling(a.plain), telling(b.plain)];
  return (a.base !== null && a.base === b.base) || differ(x.numbers, y.numbers) || differ(x.sides, y.sides);
};

// ---- names many places share ----------------------------------------------------------------

/**
 * Names given to many places, so that one of them near a dive centre may well be another than the one
 * the centre means (#235). At least four of the 37 names two centres shared in the pilot were two
 * places. Each is written as names are compared: folded, with no article, number or side.
 */
export const SHARED_NAMES = new Set([
  'acuario', 'anchor', 'anchors', 'aquario', 'aquarium', 'arch', 'arches', 'barge', 'big rock', 'black rock', 'blue cave', 'blue hole',
  'canyon', 'canyons', 'cathedral', 'cave', 'caves', 'cavern', 'caverns', 'cemetery', 'chimney', 'chimneys', 'coral garden', 'coral gardens',
  'cueva', 'drop off', 'dropoff', 'eel garden', 'eel gardens', 'faro', 'faros', 'fish bowl', 'garden', 'gardens', 'garden of eden', 'grotta',
  'grotte', 'grotto', 'harbour', 'hole in the wall', 'house', 'japanese garden', 'japanese gardens', 'jetty', 'keyhole', 'lighthouse', 'manta',
  'nursery', 'octopus garden', 'phare', 'pier', 'pinnacle', 'pinnacles', 'playground', 'plateau', 'rock', 'secret', 'shark', 'shipwreck',
  'swim through', 'swim throughs', 'three rocks', 'tug', 'tugboat', 'tunnel', 'tunnels', 'turtle', 'twin peaks', 'wall', 'white rock', 'wreck', 'wrecks',
]);

// Plain words for a place: with one of them a shared name is still the shared name.
const PLACE_WORDS = new Set(['dive', 'diving', 'site', 'spot', 'point', 'reef', 'reefs']);

/** Whether many places go by this name, its number, its side and a plain word for a place aside; so does a name of nothing else. */
export const isSharedName = (name) => {
  const { plain: whole } = folded(name);
  const own = whole.split(' ').filter((word) => !/^\d+\p{L}?$/u.test(word) && !SIDE_WORDS.has(word) && !PLACE_WORDS.has(word));
  return own.length === 0 || SHARED_NAMES.has(own.join(' ')) || SHARED_NAMES.has(whole);
};

/**
 * How two places go together by the names each has: `same`, `shared` when many places have that name,
 * `alike` when only much of it is the same, or null. `fold` is `folded`, or a caller's that remembers.
 */
export function namesMatch(mine, theirs, fold = folded) {
  let found = null;
  for (const name of mine) {
    const a = fold(name);
    for (const other of theirs) {
      const b = fold(other);
      if (a.plain === b.plain) {
        if (!isSharedName(name)) return 'same';
        found = 'shared';
      } else if (found === null && oneName(a, b)) found = 'alike';
    }
  }
  return found;
}
