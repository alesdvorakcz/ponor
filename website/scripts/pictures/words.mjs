// Words that fit, in Ponor's letters, for a site's picture (#181).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import opentype from 'opentype.js';

const file = (name) => fileURLToPath(import.meta.resolve(name));
export const FONTS = {
  name: { file: file('@expo-google-fonts/archivo/600SemiBold/Archivo_600SemiBold.ttf'), family: 'Archivo', weight: 600 },
  text: { file: file('@expo-google-fonts/archivo/500Medium/Archivo_500Medium.ttf'), family: 'Archivo', weight: 500 },
  figure: { file: file('@expo-google-fonts/ibm-plex-mono/500Medium/IBMPlexMono_500Medium.ttf'), family: 'IBM Plex Mono', weight: 500 },
};
const faces = Object.fromEntries(
  Object.entries(FONTS).map(([font, { file: path }]) => {
    const { buffer, byteOffset, byteLength } = readFileSync(path);
    return [font, opentype.parse(buffer.slice(byteOffset, byteOffset + byteLength))];
  }),
);

/** As somebody wrote it, without what has no shape: control characters, which an SVG may not have at all, and marks of direction. The Hawaiian ʻokina is the quotation mark it looks like: the typeface does not have it. */
export const plain = (words) => words.toWellFormed().replace(/ʻ/g, '‘').replace(/\p{Cf}/gu, '').replace(/[\p{Cc}\s]+/gu, ' ').trim();

/** Whether every letter can be drawn. */
export const canDraw = (words) => [...words].every((letter) => faces.name.charToGlyphIndex(letter) > 0);

/** `tight` is the space between letters, in parts of their size. */
export const widthOf = (words, { font, size, tight = 0 }) => faces[font].getAdvanceWidth(words, size) + tight * size * words.length;

/** Put on lines no wider than `most`. A word that is wider stands on one of its own. With `inside`, a line may end within a word too, after a hyphen or a slash. */
export function linesOf(words, look, most, inside = false) {
  const lines = [];
  for (const word of words.trim().split(/\s+/)) {
    for (const [at, part] of (inside ? word.split(/(?<=[\p{L}\p{N})][-–/;])(?=[\p{L}\p{N}])/u) : [word]).entries()) {
      const longer = lines.length === 0 ? part : `${lines.at(-1)}${at === 0 ? ' ' : ''}${part}`;
      if (lines.length > 0 && widthOf(longer, look) <= most) lines[lines.length - 1] = longer;
      else lines.push(part);
    }
  }
  return lines;
}

/** The largest of `sizes` at which the words have room on so many lines. With none, the smallest, cut with an ellipsis. */
export function fitted(words, { sizes, rows, most, ...look }) {
  for (const inside of [false, true]) {
    for (const size of sizes) {
      const lines = linesOf(words, { ...look, size }, most, inside);
      if (lines.length <= rows && lines.every((line) => widthOf(line, { ...look, size }) <= most)) return { size, lines, isCut: false };
    }
  }
  const size = sizes.at(-1);
  const all = linesOf(words, { ...look, size }, most, true);
  const cut = (line, more) => {
    if (!more && widthOf(line, { ...look, size }) <= most) return line;
    let short = [...line];
    while (widthOf(`${short.join('').trimEnd()}…`, { ...look, size }) > most) short = short.slice(0, -1);
    return `${short.join('').trimEnd()}…`;
  };
  const lines = all.slice(0, rows);
  return { size, isCut: true, lines: lines.map((line, at) => cut(line, at === rows - 1 && all.length > rows)) };
}
