// A site's own picture for a shared link (#181, board b181 strip 16, the owner's pick 14 B): the panel of its page on a
// drawn map. An SVG; `drawPictures.mjs` makes files of them.
import { createRequire } from 'node:module';

import { joined, orNull, SEPARATOR } from '../../app/joined.ts';
import { countryOnMap, landToKnowBy } from './land.mjs';
import { canDraw, fitted, FONTS, plain } from './words.mjs';

const { light } = createRequire(import.meta.url)('../../../src/theme/tokens.js').tokens;
/** The map's own greys, as the website's maps have them: water, and land that is another country's. */
const WATER = '#C3C9CB';
const OTHER_LAND = '#F4F5F2';

export const SIZE = { width: 1200, height: 630 };
const PANEL = { left: 48, width: 560, inside: 42 };
/** The least there is above the panel and below it. */
const EDGE = 16;
const ROOM = PANEL.width - 2 * PANEL.inside - 4;
/** In the middle of what the panel leaves free. */
const AT = { x: (PANEL.left + PANEL.width + SIZE.width) / 2, y: SIZE.height / 2 };

const escaped = (words) => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (words, { font, size, tight = 0 }, y, colour) =>
  `<text x="${PANEL.left + PANEL.inside}" y="${y}" font-family="${FONTS[font].family}" font-weight="${FONTS[font].weight}" font-size="${size}" letter-spacing="${tight * size}" fill="${colour}">${escaped(words)}</text>`;

/** The mark and the word, as in the website's header. */
const WORDMARK = `<g transform="translate(${PANEL.left + PANEL.inside} 38) scale(1.75)" fill="none" stroke="${light.fg}" stroke-linecap="round" stroke-linejoin="round"><polyline points="2,5.4 5.5,3.6 9,5.4 12.5,3.6 16,5.4 19.5,3.9" stroke-width="1.6"/><polyline points="5,4.6 7.8,17 11.6,17 14,11.4 18.4,11.4" stroke-width="2"/></g><text x="${PANEL.left + PANEL.inside + 50}" y="66" font-family="Archivo" font-weight="600" font-size="27" letter-spacing="5.4" fill="${light.fg}">PONOR</text>`;

const capital = (words) => words && words[0].toUpperCase() + words.slice(1);
const small = (words, rows) => fitted(words, { font: 'text', sizes: [28], rows, most: ROOM });
/** The kinds and the mark as a list has them. A mark that has no room there stands on a line of its own: a ban is the last thing to cut. */
function kindLines(kind, mark) {
  const both = orNull(joined([kind, mark], SEPARATOR));
  if (both === null) return [];
  const { lines, isCut } = small(capital(both), 2);
  return isCut && mark !== null ? [...small(capital(kind), 1).lines, capital(mark)] : lines;
}

const SIZES = [84, 76, 68, 60, 52, 46];
/** The panel's words from its top down, and how tall it is with them: the name as large as leaves the picture an edge. */
function panelOf({ name, depth, kind, mark, where }, sizes = SIZES) {
  const title = fitted(name, { font: 'name', tight: -0.03, sizes, rows: 3, most: ROOM });
  const parts = [WORDMARK];
  let y = 102;
  for (const line of title.lines) {
    y += title.size * 1.02;
    parts.push(text(line, { font: 'name', size: title.size, tight: -0.03 }, y, light.fg));
  }
  if (depth !== null) {
    y += 74;
    parts.push(text(depth, { font: 'figure', size: 52, tight: -0.03 }, y, light.fg));
  }
  y += depth === null ? 58 : 50;
  for (const line of [...kindLines(kind, mark), ...(where === null ? [] : small(where, 2).lines)]) {
    parts.push(text(line, { font: 'text', size: 28 }, y, light.fgMuted));
    y += 38;
  }
  const height = Math.max(y - 2, 372);
  if (height > SIZE.height - 2 * EDGE && sizes.length > 1) return panelOf({ name, depth, kind, mark, where }, sizes.slice(1));
  return { parts: parts.join(''), height };
}

function mapOf({ latitude, longitude, country }) {
  const own = country === null ? null : countryOnMap(country);
  const { countries, lakes } = landToKnowBy({ latitude, longitude, at: AT, size: SIZE, from: PANEL.left + PANEL.width });
  const drawn = countries.map(({ name, path, islets }) => {
    const fill = own === null || name === own ? light.surface : OTHER_LAND;
    return `<path d="${path}" fill="${fill}" stroke="${light.border}" stroke-width="2" stroke-linejoin="round"/>${islets === '' ? '' : `<path d="${islets}" fill="${fill}" stroke="${fill}" stroke-width="5" stroke-linejoin="round"/>`}`;
  });
  return `<rect width="${SIZE.width}" height="${SIZE.height}" fill="${WATER}"/>${drawn.join('')}${lakes === '' ? '' : `<path d="${lakes}" fill="${WATER}" stroke="${light.border}" stroke-width="2" stroke-linejoin="round"/>`}<circle cx="${AT.x}" cy="${AT.y}" r="22" fill="${light.surface}"/><circle cx="${AT.x}" cy="${AT.y}" r="17" fill="${light.fg}"/>`;
}

/**
 * Null for a site with words in letters that are not in Ponor's typeface: it would have rows of empty boxes, and the
 * website's own picture says more.
 *
 * @param {{ name: string, depth: string | null, kind: string | null, mark: string | null, where: string | null, country: string | null, latitude: number, longitude: number }} place
 */
export function pictureOf(place) {
  const [name, depth, kind, mark, where] = [place.name, place.depth, place.kind, place.mark, place.where].map((words) => (words === null ? null : orNull(plain(words))));
  if (name === null || ![name, depth, kind, mark, where].every((words) => words === null || canDraw(words))) return null;
  const { parts, height } = panelOf({ name, depth, kind, mark, where });
  const top = Math.round((SIZE.height - height) / 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE.width}" height="${SIZE.height}">${mapOf(place)}<rect x="${PANEL.left}" y="${top}" width="${PANEL.width}" height="${height}" rx="22" fill="${light.bg}"/><g transform="translate(0 ${top})">${parts}</g></svg>`;
}
