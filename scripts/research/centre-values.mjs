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
// Only what a pattern reads as more than itself: with the `v` flag an escaped hyphen is an error out of a class.
const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Where one text stands in another as whole words, both folded alike. */
export function* placesOf(needle, hay) {
  if (needle === '') return;
  const [starts, stops] = [isWord([...needle][0]), isWord([...needle].at(-1))];
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    if (!(starts && isWord([...hay.slice(Math.max(0, at - 2), at)].at(-1))) && !(stops && isWord([...hay.slice(end, end + 2)][0]))) yield at;
  }
}
const stands = (needle, hay) => !placesOf(needle, hay).next().done;

/** Whether a text holds a name, or any other words of ours, as whole words; case, accents and punctuation aside. */
export const holdsName = (text, name) => stands(normalise(name), normalise(text));

/** Whether a text spells the name so: every letter and accent, only case, spaces and the shape of a dash aside. */
export const spellsName = (text, name) => stands(spelling(name), spelling(text));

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

const DIGITS = { min: 6, max: 15 };
// What ends a number: a line, a dash with spaces round it, and any mark but those a number is written with.
// A plus starts the next one.
const NUMBER_ENDS = /[\r\n\u2028\u2029]|(?<=\s)[\u2010-\u2015\u2212-]+(?=\s)|[^\d\s+().\u2010-\u2015\u2212-]+|(?=\+)/u;

/** The phone numbers a text prints, each `{ digits, international }`: all the digits between two things that are no part of a number. */
function numbersIn(text) {
  return text.split(NUMBER_ENDS).flatMap((part) => {
    const international = /^[\s(]*(?:\+|00)/.test(part);
    // "(0)" is dialled only at home, so it is written beside a code and is not a part of the number there.
    const digits = (international ? part.replace(/\(\s*0\s*\)/g, '').replace(/^([\s(]*)00/, '$1') : part).replace(/\D/g, '');
    return digits.length >= DIGITS.min && digits.length <= DIGITS.max ? [{ digits, international }] : [];
  });
}

/** Whether a value is one phone number and nothing else. */
export const isPhone = (value) => /^[\d\s+().\u2010-\u2015\u2212-]+$/.test(value) && numbersIn(value).length === 1 && value.split(NUMBER_ENDS).filter((part) => /\d/.test(part)).length === 1;

const noZeros = (digits) => digits.replace(/^0+/, '');

// The same digits; or the same number at home, which one of them gives with the country's own code (`code`)
// and the other without it. Any other country's code has to stand in both.
function isOneNumber(a, b, code) {
  if (a.digits === b.digits) return true;
  if (code === null || !(a.international || b.international)) return false;
  const atHome = ({ digits, international }) => (!international ? noZeros(digits) : digits.startsWith(code) ? noZeros(digits.slice(code.length)) : null);
  return atHome(a) !== null && atHome(a) === atHome(b);
}

/** Whether two values hold one phone number; `code` is the calling code of the centre's country, or null. */
export const samePhone = (a, b, code) => numbersIn(a).some((one) => numbersIn(b).some((other) => isOneNumber(one, other, code)));

/** Whether a text prints the number, as a number of its own: numbers a page runs together are none we can tell apart. */
export const phoneIn = samePhone;

// ---- depths ---------------------------------------------------------------------------------

// Metres in the languages research reads, right after a figure. Not m², m/s, mm or min.
const METRES = /^[\s-]*(?:m(?:ts?|trs?|sw)?\.?(?![\p{Script=Latin}\p{N}²³])(?!\s*\/\s*(?:s|min|h)(?!\p{L}))|m[eèéë]t(?:r|er|ar)\p{L}*|м(?:етр\p{L}*)?(?![\p{L}²³])|μ(?:[εέ]τρ\p{L}*)?(?![\p{L}²³])|米|公尺|メートル|미터|เมตร)/iu;

/** Whether a quote gives the depth as a length: the figure, or the range it is an end of, with metres or feet after it. */
export function isDepthIn(quote, depth) {
  const figures = figuresIn(quote);
  const isLength = (i) => figures[i].unit === 'feet' || (figures[i].unit === null && (METRES.test(quote.slice(figures[i].end)) || (figures[i].joined && isLength(i + 1))));
  return figures.some(({ n, unit }, i) => isLength(i) && round(unit === 'feet' ? n * FEET_TO_M : n) === round(depth));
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

/** Whether a quote names the agency; what `other` stands for has a name we do not know. */
export const agencyIn = (value, quote) => value === 'other' || AGENCY_NAMES[value].some((name) => holdsName(quote, name));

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

/**
 * What the published facts say otherwise than the entry we hold: `{ field, ours, theirs }`. A field with
 * several values contradicts nothing when one of them is ours. For a set it is a member ours lacks: a page
 * that is silent on a service does not deny it. Nothing is replaced, a person looks (#235).
 */
export function contradictions(entry, facts) {
  const held = entry.held ?? {};
  const code = callingCodeOf(entry.country ?? null);
  const valuesOf = (field) => [...new Set(facts.filter((f) => f.field === field).map((f) => f.value))];
  const found = [];
  const names = [entry.name, ...altNames(entry.tags ?? {})].map(fold);
  const otherNames = valuesOf('name').filter((name) => !names.includes(fold(name)));
  if (otherNames.length > 0) found.push({ field: 'name', ours: entry.name, theirs: otherNames.join('; ') });
  for (const [field, { split, same }] of Object.entries(HELD_AS)) {
    const theirs = valuesOf(field);
    if (held[field] === undefined || theirs.length === 0) continue;
    const ours = split(held[field]);
    if (!theirs.some((value) => ours.some((mine) => same(mine, value, code)))) found.push({ field, ours: held[field], theirs: theirs.join('; ') });
  }
  for (const field of SETS) {
    const theirs = valuesOf(field);
    if (held[field] !== undefined && theirs.some((value) => !held[field].includes(value))) found.push({ field, ours: held[field], theirs });
  }
  return found;
}
