// Page text and quote matching. A fact is only published when its quote is on the page it cites,
// so this has to survive every script and typographic habit the web has (soft hyphens, curly
// quotes, ß, Greek, non-breaking spaces) without ever matching something that is not there.

export const LOOSE_SHARE = 0.8;
const RUN = 4;

export function normalise(s) {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/­/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// A name as names are compared: accents and every letter kept (`normalise` drops accents, and with
// them what tells ハハ from ババ), only case, spaces and the shape of a dash or an apostrophe aside.
export function spelling(s) {
  return s
    .normalize('NFC')
    .replace(/\u00ad/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u02bc\u2032`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Whether the text holds the name spelled that way, not as part of a longer word.
export function spelledIn(name, text) {
  const escaped = spelling(name).replace(/[\\^$.*+?()[\]{}|/-]/g, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);
  return new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escaped}(?![\\p{L}\\p{N}\\p{M}])`, 'u').test(spelling(text));
}

export function countWords(s) {
  const n = normalise(s);
  return n === '' ? 0 : n.split(' ').length;
}

export function wordRuns(s, n) {
  const words = normalise(s).split(' ').filter(Boolean);
  const runs = new Set();
  for (let i = 0; i + n <= words.length; i++) runs.add(words.slice(i, i + n).join(' '));
  return runs;
}

// exact: the whole quote is on the page. loose: one or two words differ, but at least LOOSE_SHARE
// of the quote's words sit inside four-word runs the page has. Shorter quotes have no such runs,
// so they can only be exact.
export function quoteFound(quote, pageNormalised) {
  const q = normalise(quote);
  if (q === '') return null;
  const page = ` ${pageNormalised} `;
  if (page.includes(` ${q} `)) return 'exact';
  const words = q.split(' ');
  if (words.length < RUN) return null;
  const pageRuns = wordRuns(pageNormalised, RUN);
  const covered = new Array(words.length).fill(false);
  for (let i = 0; i + RUN <= words.length; i++) {
    if (pageRuns.has(words.slice(i, i + RUN).join(' '))) {
      for (let j = i; j < i + RUN; j++) covered[j] = true;
    }
  }
  const share = covered.filter(Boolean).length / words.length;
  return share >= LOOSE_SHARE ? 'loose' : null;
}

// HTML entity names are case-sensitive (szlig vs. Szlig, scaron vs. Scaron), so lookups are too.
// Latin-1 is U+00A0..U+00FF in this order; the rest are the letters and marks pages commonly
// write by name in Central European, Greek-adjacent and typographic text.
const LATIN1 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ');
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  ...Object.fromEntries(LATIN1.map((name, i) => [name, String.fromCharCode(0xa0 + i)])),
  Scaron: '\u0160', scaron: '\u0161', Ccaron: '\u010c', ccaron: '\u010d', Rcaron: '\u0158', rcaron: '\u0159',
  Zcaron: '\u017d', zcaron: '\u017e', Ecaron: '\u011a', ecaron: '\u011b', Ncaron: '\u0147', ncaron: '\u0148',
  Dcaron: '\u010e', dcaron: '\u010f', Tcaron: '\u0164', tcaron: '\u0165', Uring: '\u016e', uring: '\u016f',
  Lstrok: '\u0141', lstrok: '\u0142', OElig: '\u0152', oelig: '\u0153', Aogon: '\u0104', aogon: '\u0105',
  Eogon: '\u0118', eogon: '\u0119', Nacute: '\u0143', nacute: '\u0144', Sacute: '\u015a', sacute: '\u015b',
  Zacute: '\u0179', zacute: '\u017a', Zdot: '\u017b', zdot: '\u017c', Cacute: '\u0106', cacute: '\u0107', Yuml: '\u0178',
  ndash: '\u2013', mdash: '\u2014', lsquo: '\u2018', rsquo: '\u2019', sbquo: '\u201a', ldquo: '\u201c',
  rdquo: '\u201d', bdquo: '\u201e', hellip: '\u2026', euro: '\u20ac', trade: '\u2122', bull: '\u2022',
};

function decodeEntities(s) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
    if (name) return NAMED[name] ?? m;
    const cp = dec ? Number(dec) : parseInt(hex, 16);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

const DROPPED = ['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'aside', 'form', 'template', 'iframe'];
const BLOCK_TAG = /^\/?(?:address|article|blockquote|body|br|dd|div|dl|dt|fieldset|figcaption|figure|h[1-6]|hr|html|li|main|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)(?:\s[^>]*)?\/?$/i;

// The page is site-controlled, so every scan below moves forward only. A close that is not found
// once cannot be found for a later opener either, so the scan stops instead of restarting at each
// opener (lazy regexes over openers that never close are quadratic: hours at the reader's size cap).
// Finds the first `opener ... closer` span at or after `from`: [start, endOfCloser, endOfOpenTag].
function findBlock(s, openRe, closeRe, from, comment = false) {
  openRe.lastIndex = from;
  const open = openRe.exec(s);
  if (!open) return null;
  // A comment has no start tag: its own "-->" must not be skipped, and a ">" inside it is text.
  const tagEnd = comment ? open.index + open[0].length - 1 : s.indexOf('>', open.index);
  if (tagEnd < 0) return null;
  closeRe.lastIndex = tagEnd + 1;
  const close = closeRe.exec(s);
  if (!close) return null;
  return [open.index, close.index + close[0].length, tagEnd + 1, close.index];
}

function removeBlocks(s, openRe, closeRe, comment = false) {
  let out = '';
  let pos = 0;
  for (let block = findBlock(s, openRe, closeRe, pos, comment); block; block = findBlock(s, openRe, closeRe, pos, comment)) {
    out += s.slice(pos, block[0]);
    pos = block[1];
  }
  return out + s.slice(pos);
}

// Tags become a line break (block-level) or nothing. A "<" with no ">" after it is plain text.
function stripTags(s) {
  let out = '';
  let pos = 0;
  for (;;) {
    const lt = s.indexOf('<', pos);
    const gt = lt < 0 ? -1 : s.indexOf('>', lt);
    if (gt < 0) return out + s.slice(pos);
    if (gt === lt + 1) {
      out += s.slice(pos, gt + 1);
    } else {
      out += s.slice(pos, lt) + (BLOCK_TAG.test(s.slice(lt + 1, gt)) ? '\n' : '');
    }
    pos = gt + 1;
  }
}

const TITLE_OPEN = /<title(?=[\s>\/])/gi;
const TITLE_CLOSE = /<\/title\s*>/gi;

// <head> and <title> are not page content, so the title is returned apart and kept out of `text`.
export function htmlToText(html) {
  const titleBlock = findBlock(html, TITLE_OPEN, TITLE_CLOSE, 0);
  const title = titleBlock
    ? decodeEntities(html.slice(titleBlock[2], titleBlock[3])).replace(/\s+/g, ' ').trim() || null
    : null;
  let rest = removeBlocks(html, /<!--/g, /-->/g, true);
  rest = removeBlocks(rest, /<head(?=[\s>])/gi, /<\/head\s*>/gi);
  rest = removeBlocks(rest, TITLE_OPEN, TITLE_CLOSE);
  for (const tag of DROPPED) rest = removeBlocks(rest, new RegExp(`<${tag}(?=[\\s>])`, 'gi'), new RegExp(`<\\/${tag}\\s*>`, 'gi'));
  const body = stripTags(rest);
  const text = decodeEntities(body)
    .split('\n')
    .map((line) => line.replace(/[\s ]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return { title, text };
}

// ---- links ----------------------------------------------------------------------------------

const ANCHOR = /<\/?a(?=[\s>/])/gi;
const BASE_OPEN = /<base(?=[\s>/])/i;
const HREF = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
// A link may be a whole card of a page; its words are at its start.
const MAX_ANCHOR_HTML = 5000;

const hrefOf = (tag) => {
  const m = HREF.exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3]).trim() : null;
};

/**
 * Every link of a page as the page writes it, in page order, and the address its relative ones start
 * from (`<base>`), or null. Unlike the text this keeps the menu, the header and the footer, where a
 * website's own links mostly are (#235). As above, the scan only moves forward.
 */
export function anchors(html) {
  let rest = removeBlocks(html, /<!--/g, /-->/g, true);
  for (const tag of ['script', 'style', 'template']) rest = removeBlocks(rest, new RegExp(`<${tag}(?=[\\s>])`, 'gi'), new RegExp(`<\\/${tag}\\s*>`, 'gi'));
  const baseAt = BASE_OPEN.exec(rest);
  const baseEnd = baseAt ? rest.indexOf('>', baseAt.index) : -1;
  const links = [];
  let open = null;
  const close = (end) => {
    if (open === null) return;
    const inner = rest.slice(open.from, Math.min(end, open.from + MAX_ANCHOR_HTML));
    links.push({ href: open.href, text: decodeEntities(stripTags(inner)).replace(/[\s\p{Cc}]+/gu, ' ').trim() });
    open = null;
  };
  ANCHOR.lastIndex = 0;
  for (let m = ANCHOR.exec(rest); m; m = ANCHOR.exec(rest)) {
    // A link cannot hold another, so one that never closes ends where the next begins.
    close(m.index);
    const tagEnd = rest.indexOf('>', m.index);
    if (tagEnd < 0) break;
    ANCHOR.lastIndex = tagEnd + 1;
    if (m[0][1] === '/') continue;
    const href = hrefOf(rest.slice(m.index, tagEnd));
    if (href !== null) open = { href, from: tagEnd + 1 };
  }
  close(rest.length);
  return { base: baseEnd < 0 ? null : hrefOf(rest.slice(baseAt.index, baseEnd)), links };
}
