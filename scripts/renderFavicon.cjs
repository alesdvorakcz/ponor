// @ts-check
/**
 * **The browser tab's icon** — shared, like `renderTabGlyph.cjs`, by the build
 * (`scripts/build-icons.mjs`, which writes `assets/images/favicon.png`) and the test that holds
 * the committed file to its SVG (`src/theme/markAsset.test.ts`).
 *
 * A tab draws it at 16 points, where DESIGN.md §0.3 asks for the mark flat and in one colour, so
 * this is the Dives tab's drawing (`assets/tab-mark.svg`) and not a smaller app icon. It brings its
 * own ground, the app icon's, because a browser's tab bar is light or dark by the browser's theme
 * and a bare mark would vanish on one of them.
 */
const sharp = require('sharp');

const { tokens } = require('../src/theme/tokens.js');
const { renderTabGlyphPng } = require('./renderTabGlyph.cjs');

/** Four times the largest size Expo puts in `favicon.ico` (16, 32 and 48). */
const SIZE = 192;
/** The mark's width on the tile, its strokes included. */
const MARK_WIDTH = 144;
/** The tile's corner, close to the one iOS cuts the app icon with. */
const RADIUS = 42;

/**
 * @param {string} svgText the text of `assets/tab-mark.svg`
 * @returns {Promise<Buffer>} a PNG, `SIZE` square, clear outside its rounded corners
 */
async function renderFaviconPng(svgText) {
  // Trimmed to its ink, so the drawing is centred rather than the 22-unit frame around it.
  const glyph = await sharp(await renderTabGlyphPng(svgText, 8)).trim().resize({ width: MARK_WIDTH }).png().toBuffer();
  const { width, height } = await sharp(glyph).metadata();
  const alpha = await sharp(glyph).extractChannel('alpha').toBuffer();
  const mark = await sharp({ create: { width, height, channels: 3, background: tokens.dark.fg } })
    .joinChannel(alpha)
    .png()
    .toBuffer();
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" rx="${RADIUS}" fill="${tokens.dark.bg}"/></svg>`;
  return sharp(Buffer.from(tile)).composite([{ input: mark }]).png().toBuffer();
}

module.exports = { renderFaviconPng };
