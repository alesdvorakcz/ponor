// One picture as Ponor's pages draw it (#267), in two files. A phone's page has the whole picture, and above it its own
// top edge running on, blurred and darkened, for the page's bar to stand on; the picture comes out of that over its first
// tenth. Where no bar stands on it, in the app's wide window and on ponor.app, it is the plain picture. All of it is
// made here, once, so a page only shows a file: it cuts nothing, blurs nothing and lays nothing over it.
import { createHash } from 'node:crypto';

import sharp from 'sharp';

/** Wide enough for a phone's whole width at three pixels a point. A smaller picture is never enlarged. */
export const WIDEST = 1320;
/** How much of the width stands above the picture. A page shows as much of it as its bar and its phone's top need. */
export const TOP = 0.28;
/** A picture taller than this to its width is cut, so that a page's name is still on the first screen. */
export const TALLEST = 1 / 1.24;
/** Over how much of the width the picture comes out of its blurred top. */
const FADE = 40 / 393;
const PREVIEW = 24;
const QUICK = { compressionLevel: 1 };

const svg = (width, height, stops) =>
  Buffer.from(
    `<svg width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1">${stops
      .map(([at, colour, opacity]) => `<stop offset="${at}" stop-color="${colour}" stop-opacity="${opacity}"/>`)
      .join('')}</linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/></svg>`,
  );

/**
 * `original` is the picture as it was downloaded. `edges` is what goes off a scan before anything else, in per cent from
 * the top, the right, the bottom and the left: a glass plate's black rim, a page's caption. `focus` is which part of a
 * tall picture is kept: 0 its top, 1 its bottom. Answers the two files, `bytes` and `plain`, and what a page has to know
 * of them before it has them.
 */
export async function makeFile(original, { slug, edges = [0, 0, 0, 0], focus = 0.35 }) {
  // Every step between is lossless: a JPEG made of a JPEG twice over would show it.
  const upright = await sharp(original).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').png(QUICK).toBuffer({ resolveWithObject: true });
  const of = (whole, percent) => Math.round((whole * percent) / 100);
  const [above, right, below, left] = [of(upright.info.height, edges[0]), of(upright.info.width, edges[1]), of(upright.info.height, edges[2]), of(upright.info.width, edges[3])];
  const seen = await sharp(upright.data)
    .extract({ left, top: above, width: upright.info.width - left - right, height: upright.info.height - above - below })
    .png(QUICK)
    .toBuffer({ resolveWithObject: true });
  const width = Math.min(seen.info.width, WIDEST);
  const whole = await sharp(seen.data).resize(width).png(QUICK).toBuffer({ resolveWithObject: true });
  const kept = Math.min(whole.info.height, Math.round(width * TALLEST));
  const picture =
    kept === whole.info.height
      ? whole.data
      : await sharp(whole.data).extract({ left: 0, top: Math.round((whole.info.height - kept) * focus), width, height: kept }).png(QUICK).toBuffer();

  const top = Math.round(width * TOP);
  const fade = Math.min(Math.round(width * FADE), kept);
  const band = await sharp(picture)
    .extract({ left: 0, top: 0, width, height: Math.max(8, Math.round(kept * 0.14)) })
    .resize(width, top + fade, { fit: 'fill' })
    .blur(Math.max(1, width / 16))
    .toBuffer();
  const faded = await sharp(picture)
    .ensureAlpha()
    .composite([{ input: svg(width, kept, [[0, '#fff', 0], [fade / kept, '#fff', 1]]), blend: 'dest-in' }])
    .png()
    .toBuffer();
  const drawn = await sharp({ create: { width, height: top + kept, channels: 3, background: '#111820' } })
    .composite([
      { input: band, left: 0, top: 0 },
      { input: faded, left: 0, top },
      // The bar's words are light on every picture, a snowy one too: 4.5 to 1 down to their lower edge, which stands at
      // two thirds of this on every phone. Over pure white that takes 0.59.
      { input: svg(width, top + fade, [[0, '#080B0F', 0.8], [0.67, '#080B0F', 0.59], [1, '#080B0F', 0]]), left: 0, top: 0 },
    ])
    .png()
    .toBuffer();

  const file = await sharp(drawn).webp({ quality: 78, effort: 6 }).toBuffer();
  const preview = await sharp(drawn).resize(PREVIEW).webp({ quality: 50 }).toBuffer();
  return {
    bytes: file,
    plain: await sharp(picture).webp({ quality: 78, effort: 6 }).toBuffer(),
    made: {
      // The name holds what is in the file: it is kept for a year wherever it was seen, so another picture has another name.
      file: `${slug}-${createHash('sha256').update(file).digest('hex').slice(0, 8)}.webp`,
      width,
      height: top + kept,
      top,
      preview: preview.toString('base64'),
    },
  };
}
