// @ts-check
/**
 * **The picture at the top of the two auth mails** (#14) — shared, like `renderFavicon.cjs`, by the
 * build (`scripts/build-icons.mjs`, which writes `public/mail/icon.png`) and the test that holds the
 * committed file to its SVG (`src/theme/markAsset.test.ts`).
 *
 * The app icon's drawing and ground, in colour as on the home screen: a mail is outside the app, so
 * this is the icon a diver knows and not colour spent on the interface (DESIGN.md §0.1, §0.3). It
 * brings its own rounded tile, because a mail program cuts no corners, and the mark sits further in
 * than on the home screen, as the canvas draws it at this size.
 */
const sharp = require('sharp');

const { tokens } = require('../src/theme/tokens.js');
const { paintMark } = require('./paintMark.cjs');

/** Three times the 44 points the mails draw it at. */
const SIZE = 132;
/** The mark's frame on the tile: 32 of the 44 points. */
const MARK = 96;
/** The tile's corner: 10 of the 44 points, close to the one iOS cuts the app icon with. */
const RADIUS = 30;

/**
 * @param {string} markSvg the text of `assets/mark.svg`, its colours still placeholders
 * @returns {Promise<Buffer>} a PNG, `SIZE` square, clear outside its rounded corners
 */
async function renderMailIconPng(markSvg) {
  const mark = await sharp(Buffer.from(paintMark(markSvg))).resize(MARK, MARK).png().toBuffer();
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" rx="${RADIUS}" fill="${tokens.dark.bg}"/></svg>`;
  return sharp(Buffer.from(tile)).composite([{ input: mark }]).png().toBuffer();
}

module.exports = { renderMailIconPng };
