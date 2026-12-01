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

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', shy: '­', deg: '°' };

function decodeEntities(s) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? m;
    const cp = dec ? Number(dec) : parseInt(hex, 16);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

const DROPPED = 'script|style|noscript|svg|nav|header|footer|aside|form|template|iframe';
const BLOCK = 'address|article|blockquote|body|br|dd|div|dl|dt|fieldset|figcaption|figure|h[1-6]|hr|html|li|main|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul';

// <head> and <title> are not page content, so the title is returned apart and kept out of `text`.
export function htmlToText(html) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() || null : null;
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, '')
    .replace(/<title[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(new RegExp(`<(${DROPPED})[\\s>][\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '')
    .replace(new RegExp(`<\\/?(?:${BLOCK})(?:\\s[^>]*)?\\/?>`, 'gi'), '\n')
    .replace(/<[^>]+>/g, '');
  const text = decodeEntities(body)
    .split('\n')
    .map((line) => line.replace(/[\s ]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return { title, text };
}
