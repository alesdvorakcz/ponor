// What a dive centre's facts may say, and when two of them are the same (#235). A website writes a phone
// number, an address or a link in its own way, so each is compared by what it means: a number by its
// digits, a link by its host and path, the rest without case, accents, punctuation and spacing.
import { callingCodeOf } from '../catalogue/country.mjs';
import { altNames } from '../osm/map.mjs';
import { websitesIn } from './centre-queue.mjs';
import { FEET_TO_M, figuresIn } from './check.mjs';
import { hostOf, tenantOf } from './domains.mjs';
import { fold } from './names.mjs';
import { normalise, spelling } from './text.mjs';
import { round } from './values.mjs';

/** The closed sets of DESIGN.md §6, as src/domain/types.ts has them (a test keeps the two equal). */
export const SERVICES = ['air', 'nitrox', 'trimix', 'rental', 'courses', 'boat', 'shore', 'repair'];
export const AGENCIES = ['padi', 'ssi', 'cmas', 'naui', 'sdi_tdi', 'raid', 'gue', 'bsac', 'iantd', 'other'];

/** One fact holds one value; a set has a fact for each of its members. */
export const CENTRE_FIELDS = ['name', 'website', 'phone', 'email', 'address', 'opening_hours', 'services', 'agencies', 'about'];
const SETS = ['services', 'agencies'];

/** How far from a centre the sites it goes to may lie. Trips farther off are `abroad` in its result. */
export const REACH_KM = 50;

// ---- words ----------------------------------------------------------------------------------

// A letter or a digit that stands apart from its neighbours. Japanese, Chinese, Korean, Thai and their like
// write on without a space, so none of theirs makes a name beside it a part of a longer word.
const WORD = String.raw`[[\p{L}\p{N}\p{M}]--[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]]`;
const WORD_CHAR = new RegExp(WORD, 'v');
const isWord = (char) => char !== undefined && WORD_CHAR.test(char);
const isLetter = (char) => isWord(char) && !/\p{N}/u.test(char);
// Only what a pattern reads as more than itself: with the `v` flag an escaped hyphen is an error out of a class.
const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Where one text stands in another as whole words, both folded alike. `joins` says what makes a word longer. */
export function* placesOf(needle, hay, joins = isWord) {
  if (needle === '') return;
  const [starts, stops] = [joins([...needle][0]), joins([...needle].at(-1))];
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    if (!(starts && joins([...hay.slice(Math.max(0, at - 2), at)].at(-1))) && !(stops && joins([...hay.slice(end, end + 2)][0]))) yield at;
  }
}
const stands = (needle, hay, joins) => !placesOf(needle, hay, joins).next().done;

/** Whether a text holds a name, or any other words of ours, as whole words; case, accents and punctuation aside. */
export const holdsName = (text, name) => stands(normalise(name), normalise(text));

/** Whether a text spells the name so: every letter and accent, only case, spaces and the shape of a dash aside. */
export const spellsName = (text, name) => stands(spelling(name), spelling(text));

/** The same, and not cut in the middle of its figures: *Mo–Fr 9:00* is not what *Mo–Fr 9:00–17:00* says. */
export function spellsWhole(text, words) {
  const [hay, needle] = [spelling(text), spelling(words)];
  return [...placesOf(needle, hay)].some((at) => {
    const [before, after] = [hay.slice(Math.max(0, at - 4), at), hay.slice(at + needle.length, at + needle.length + 4)];
    return !(/^\d/.test(needle) && /\d(?:[:.,/]|\s?-\s?)$/.test(before)) && !(/\d$/.test(needle) && /^(?:[:.,/]|\s?-\s?)\d/.test(after));
  });
}

// What a dive centre is called by where it has no name of its own, in the languages of the queue.
const GENERAL = new Set(
  `dive dives diving diver divers divecenter divecentre diveshop scuba snorkel snorkeling snorkelling freediving freedive apnea underwater water watersport watersports
  center centre centers centres central club clubs school schools academy shop shops store base station service services team sport sports resort resorts tours trips
  the a an and of for in at to e y et und i en de del della di da do du des la le les l el los las il lo der die das s d
  gmbh ltd inc llc sl srl sas co company padi ssi cmas naui sdi tdi raid gue bsac iantd
  plongee plongees sous marine ecole magasin boutique subaquatique subaquatiques
  buceo buceos submarinismo centro centros escuela tienda subacuatico subacuaticas actividades
  mergulho mergulhos escola loja mergullo
  immersioni immersione subacquea subacquee subacqueo subacquei sub scuola negozio
  tauchen tauch taucher tauchschule tauchbasis tauchclub tauchcenter tauchcentrum tauchzentrum tauchsport tauchsportclub tauchshop tauchverein tauchertreff zentrum schule verein
  duik duiken duiker duikcentrum duikschool duikclub duikshop duikwinkel duikvereniging centrum winkel
  dyk dykning dykke dykker dykkere dykcenter dykkerklub sportsdykkerklub dykkersenter dykkerklubb dykarklubb dykarcenter klub klubb senter
  sukellus sukelluskeskus sukellusseura sukelluskauppa
  nurkowanie nurkowania nurkowe nurkowy nurkow szkola sklep baza
  potapeni potapecske potapecsky potapecska potapeci potapani potapanie potapacska potapacske skola prodejna centrum
  ronilacki ronilacko ronilacka ronjenje centar skola
  buvar buvarkodas buvarkozpont buvariskola buvarbolt kozpont iskola bolt
  dalis dalıs merkezi merkez okulu okul kulubu kulup su altı alti
  καταδυτικο καταδυσεις καταδυσεων κεντρο σχολη
  дайвинг дайвинга дайв дайвер дайверов центр клуб школа магазин подводного плавания водолазный
  מרכז צלילה מועדון غوص الغوص للغوص مركز نادي مدرسة
  lan bien trung tam selam menyelam pusat kursus toko`.split(/\s+/).map(fold),
);
// The same in scripts that run words together, the longest first, as they are taken out of a name.
const GENERAL_RUNS = `スキューバダイビング ダイビングサービス ダイビングスクール ダイビングショップ ダイビングセンター ダイビング ダイバーズ ダイバー スキューバ スクール ショップ センター サービス クラブ マリン
  潜水 潛水 潜店 潛店 中心 俱乐部 俱樂部 学校 學校 教室 水肺 다이빙 다이브 스쿠버 센터 클럽 스쿨 학교 리조트 샵 숍 โรงเรียน ศูนย์ ร้าน สอน ดำน้ำ`
  .split(/\s+/).map(fold).sort((a, b) => b.length - a.length);

/** Whether a name is nothing but general words, such as *Dive Center*, *Tauchschule* or ダイビングショップ: the name of many centres. */
export const isGeneralName = (name) =>
  fold(name).split(' ').every((word) => GENERAL.has(word) || /^\p{N}*$/u.test(GENERAL_RUNS.reduce((left, run) => left.replaceAll(run, ''), word)));

// ---- phones ---------------------------------------------------------------------------------

// A lone number has six digits at least, one of several beside each other seven: an area code may have six.
const DIGITS = { alone: 6, joined: 7, max: 15 };
// Hyphens of every shape, the Japanese long vowel mark and the drawn line, which stand for one between digits.
const DASH = '\\u2010-\\u2015\\u2212\\u2500\\u30fc-';
// What ends a number: a line, a dash with spaces round it, and any mark but those a number is written with.
// A plus starts the next one.
const NUMBER_ENDS = new RegExp(`([\\r\\n\\u2028\\u2029]|(?<=\\s)[${DASH}]+(?=\\s)|[^\\d\\s+().${DASH}]+|(?=\\+))`, 'u');
// What joins two parts of a number as well as two numbers: a slash, or a dash with spaces round it, also
// when one of these spaces is the end of the line.
const JOINT = new RegExp(`^[/\\\\\\u2044\\u2215${DASH}]+$`, 'u');
const DASH_FIRST = new RegExp(`^\\s*[${DASH}]`, 'u');
const DASH_LAST = new RegExp(`[${DASH}]\\s*$`, 'u');

// Italy and its like dial the 0 from abroad too; Hungary dials 06 at home, not 0.
const KEEPS_ZERO = new Set(['IT', 'SM', 'VA', 'CI', 'GA', 'CG']);

function readNumber(part, country) {
  const international = /^[\s(]*(?:\+|00)/.test(part);
  // "(0)" stands beside a code for those who dial at home.
  const text = international ? part.replace(/\(\s*0\s*\)/g, KEEPS_ZERO.has(country) ? '0' : '').replace(/^([\s(]*)00/, '$1') : part;
  const digits = text.replace(/\D/g, '');
  const code = callingCodeOf(country);
  // Of a number with a code, what is dialled at home counts for its length. No code has more than three digits.
  const own = !international ? digits.length : digits.length - (code !== null && digits.startsWith(code) ? code.length : 3);
  return { digits, international, own };
}

/**
 * The phone numbers a text prints, each `{ digits, international }`: all the digits between two things that
 * are no part of a number. A slash and a spaced dash stand between two numbers and as often inside one
 * (`051/555-012`), so parts joined by them count only when each is long enough to be a number, area and all.
 */
function numbersIn(text, country) {
  const chains = [];
  let between = null;
  let last = '';
  text.normalize('NFKC').split(NUMBER_ENDS).forEach((part, i) => {
    if (i % 2 === 1 || part === undefined || !/\d/.test(part)) {
      if (between !== null) between += part ?? '';
      return;
    }
    const mark = between?.replace(/\s/g, '') ?? null;
    const isJoined = mark !== null && (JOINT.test(mark) || (mark === '' && (DASH_FIRST.test(part) || DASH_LAST.test(last))));
    if (!isJoined) chains.push([]);
    chains.at(-1).push(readNumber(part, country));
    last = part;
    between = '';
  });
  return chains.flatMap((parts) => {
    const least = parts.length === 1 ? DIGITS.alone : DIGITS.joined;
    return parts.every(({ digits, own }) => own >= least && digits.length <= DIGITS.max) ? parts : [];
  });
}

/** Whether a value is one phone number and nothing else. */
export function isPhone(value) {
  const text = value.normalize('NFKC');
  return new RegExp(`^[\\d\\s+().${DASH}]+$`, 'u').test(text) && text.split(NUMBER_ENDS).filter((part, i) => i % 2 === 0 && /\d/.test(part)).length === 1 && numbersIn(value, null).length === 1;
}

// A number printed for people at home, as it is dialled from abroad: the country's code in place of its 0. A
// number with no 0 has no area code, or belongs to a country without any, and stays as it is printed.
function fromAbroad({ digits }, country) {
  const code = callingCodeOf(country);
  if (code === null || country === 'HU' || !/^0[1-9]/.test(digits)) return null;
  return code + (KEEPS_ZERO.has(country) ? digits : digits.slice(1));
}

/**
 * Whether a text prints the number, as a number of its own: digit for digit, with its code when it has one.
 * The code of the centre's own country may be added in place of the 0, and nothing may be left out.
 */
export function phoneIn(value, text, country) {
  const [mine] = numbersIn(value, country);
  if (mine === undefined) return false;
  return numbersIn(text, country).some((one) =>
    one.international === mine.international ? one.digits === mine.digits : mine.international && fromAbroad(one, country) === mine.digits);
}

// What a number may be with its country's code: for comparing, not for publishing.
function whole({ digits, international }, country) {
  const code = callingCodeOf(country);
  if (international || code === null) return [`${international ? '+' : ''}${digits}`];
  const dialled = country === 'HU' ? digits.replace(/^06/, '') : KEEPS_ZERO.has(country) ? digits : digits.replace(/^0/, '');
  return [`+${code}${dialled}`];
}

/** Whether a phone number we hold, or one of several, is on a page or is the one a page gave: with the code on either side. */
export function samePhone(held, text, country) {
  // OpenStreetMap parts two numbers with a semicolon, and writes a slash inside one as anybody does.
  const ours = held.split(/[;,]/).map((one) => readNumber(one.normalize('NFKC'), country)).filter(({ digits }) => digits.length >= DIGITS.alone && digits.length <= DIGITS.max);
  const known = new Set(ours.flatMap((one) => whole(one, country)));
  return numbersIn(text, country).some((one) => whole(one, country).some((form) => known.has(form)));
}

// ---- depths ---------------------------------------------------------------------------------

// Metres in the languages research reads, right after a figure. Not m², m/s, mm or min.
const METRES = /^[\s-]*(?:m(?:ts?|trs?|sw)?\.?(?![\p{Script=Latin}\p{N}])(?!\s*\/\s*(?:s|min|h)(?!\p{L}))|m[eèéë]t(?:r|er|ar)\p{L}*|м(?:етр\p{L}*)?(?![\p{L}\p{N}])|μ(?:[εέ]τρ\p{L}*)?(?![\p{L}\p{N}])|米|公尺|メートル|미터|เมตร|ม\.?(?!\p{L})|מ(?:['׳]|טר\p{L}*)|م(?:تر\p{L}*)?(?!\p{L}))/iu;

/** A quote as its figures and units are read: full-width digits and one-letter metres (１８ｍ, 18㍍) as anybody writes them. */
export const foldFigures = (quote) => quote.normalize('NFKC');

/** Where a quote gives the depth as a length, in the quote folded so: the figure, or the deeper end of a range, with metres or feet after it. */
export const depthsIn = (quote, depth) => lengthsIn(quote).filter(({ metres, isLesser }) => metres === round(depth) && !isLesser).map(({ start }) => start);

/** The lengths a text gives, folded so: where each figure starts, how many metres it is, and whether a range goes on to a greater one. */
export function lengthsIn(quote) {
  const text = foldFigures(quote);
  const figures = figuresIn(text);
  const isLength = (i) => figures[i].unit === 'feet' || (figures[i].unit === null && (METRES.test(text.slice(figures[i].end)) || (figures[i].joined && isLength(i + 1))));
  const isLesser = (i) => figures[i].joined && isLength(i + 1) && figures[i + 1].n > figures[i].n;
  return figures.flatMap(({ n, unit, start }, i) => (isLength(i) ? [{ start, metres: round(unit === 'feet' ? n * FEET_TO_M : n), isLesser: isLesser(i) }] : []));
}
export const isDepthIn = (quote, depth) => depthsIn(quote, depth).length > 0;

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

/** Whether a quote names the agency; what `other` stands for has a name we do not know. A figure may stand beside it (`PADI5スター`). */
export const agencyIn = (value, quote) => value === 'other' || AGENCY_NAMES[value].some((name) => stands(name, normalise(quote), isLetter));

// ---- services -------------------------------------------------------------------------------

// The two gases have one name nearly everywhere. What else a centre does is said in too many ways to look for.
const GASES = {
  nitrox: /nitrox|\bean ?x?(?: ?\d+)?\b|enriched air|нитрокс|наитрокс|ナイトロックス|エンリッチ|나이트록스|高氧|ไนตรอกซ/u,
  trimix: /trimix|тримикс|トライミックス|트라이믹스|三混/u,
};

/** Whether a quote can speak for a service: a gas by its name, the others as the researcher read it. */
export const serviceIn = (value, quote) => GASES[value]?.test(normalise(quote).normalize('NFKC')) ?? true;

// ---- addresses on the web -------------------------------------------------------------------

export const emailIn = (value, text) =>
  new RegExp(`(?<!${WORD}|[._%+\\-])${escaped(value.toLowerCase())}(?!${WORD}|-|\\.${WORD})`, 'v').test(text.toLowerCase());

// What a link carries to count where its visitors came from.
const TRACKING = /^(?:utm_.*|fbclid|gclid)$/i;

/**
 * A web address by its host, its path and its query, which may be all that tells two shops of a chain apart
 * (`shop.php?id=2`). The scheme, `www.`, a last slash and what counts the visitors tell no two pages apart.
 */
export function urlKey(url) {
  const { pathname, search } = new URL(url);
  const query = search.slice(1).split('&').filter((pair) => pair !== '' && !TRACKING.test(pair.split('=')[0])).join('&');
  return `${hostOf(url)}${pathname.replace(/\/+$/, '')}${query === '' ? '' : `?${query}`}`;
}

// An address as pages print it, with or without its scheme and `www.`, and never as a part of a longer one.
const printed = (address, text) =>
  new RegExp(`(?<!${WORD}|-)(?<!(?<!www)\\.)${escaped(address)}(?!${WORD}|-|\\.${WORD})`, 'v').test(text.toLowerCase());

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
  phone: { split: (value) => [value], same: samePhone },
  email: { split: several, same: (a, b) => a.toLowerCase() === b.toLowerCase() },
  address: { split: (value) => [value], same: (a, b) => normalise(a) === normalise(b) },
  opening_hours: { split: (value) => [value], same: (a, b) => normalise(a) === normalise(b) },
};

/** Whether two values of a centre's field say the same, each written in its own way. A set is not read here. */
export function saysSame(field, a, b, country) {
  if (!(field in HELD_AS) || !a || !b) return false;
  const { split, same } = HELD_AS[field];
  return split(a).some((mine) => split(b).some((theirs) => same(mine, theirs, country)));
}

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
    if (!theirs.some((value) => ours.some((mine) => same(mine, value, entry.country ?? null)))) found.push({ field, ours: held[field], theirs: theirs.join('; ') });
  }
  for (const field of SETS) {
    const theirs = valuesOf(field);
    if (held[field] !== undefined && theirs.some((value) => !held[field].includes(value))) found.push({ field, ours: held[field], theirs });
  }
  return found;
}
