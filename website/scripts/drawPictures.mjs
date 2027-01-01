// Draws every public site's own picture for a shared link (#181) into the build, before the website is put up:
//
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… node scripts/drawPictures.mjs [--some]
//
// The Worker draws nothing: it has 10 ms for an answer, and a picture takes fifty. As files they cost none of its
// requests either. `--some` is one in forty, for a pull request's preview.
//
// It asks the built website itself for its `/places.json`, where every word is ready to be shown, so that a picture
// says what a row of a list says. Wrangler sends only files that are not there yet, and the same site gives the same
// file, so nothing of this is kept between two deploys.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, Worker, workerData } from 'node:worker_threads';

import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

import { joined, listed, orNull, SEPARATOR } from '../app/joined.ts';
import { countryOnMap } from './pictures/land.mjs';
import { pictureOf } from './pictures/picture.mjs';
import { FONTS } from './pictures/words.mjs';

const ONE_IN = 40;
/** The list has every site the counts of the countries speak of, but for a few. */
const ENOUGH = 0.9;

/** @param {import('../app/placesFile.ts').PlacesFile} file */
export function placesIn({ regions, countries, kinds, sites }) {
  const counted = countries.reduce((all, [, , count]) => all + count, 0);
  if (sites.length === 0 || sites.length < counted * ENOUGH) throw new Error(`/places.json has ${sites.length} sites, and its countries count ${counted}`);
  return sites.flatMap(([path, name, , latitude, longitude, , its, depth, region, country, mark]) => {
    if (latitude === null || longitude === null) return [];
    const kind = orNull(joined([listed(its.map((one) => kinds[one] ?? one)), mark || null], SEPARATOR));
    return [
      {
        end: path.slice(-12),
        name,
        depth: depth || null,
        kind: kind && kind[0].toUpperCase() + kind.slice(1),
        where: orNull(joined([regions[region]?.[0] ?? null, countries[country]?.[0] ?? null], ', ')),
        country: countries[country]?.[0] ?? null,
        latitude,
        longitude,
      },
    ];
  });
}

/** One picture as a file; null for a site that has none. */
export async function fileOf(place) {
  const svg = pictureOf(place);
  if (svg === null) return null;
  const font = { fontFiles: Object.values(FONTS).map(({ file }) => file), loadSystemFonts: false, defaultFontFamily: 'Archivo' };
  const drawn = new Resvg(svg, { font }).render().asPng();
  // A few flat greys: in a palette it is a third of the size, and looks the same.
  return sharp(drawn).png({ palette: true, colours: 64, dither: 0, effort: 7 }).toBuffer();
}

async function drawInto(places, into) {
  for (const place of places) {
    const picture = await fileOf(place);
    if (picture !== null) writeFileSync(`${into}/${place.end}.png`, picture);
  }
}

/** Draws them on every core there is, and answers how many places were asked for. */
export async function drawPictures({ file, into, some = false }) {
  const places = placesIn(file).filter((_, at) => !some || at % ONE_IN === 0);
  const unknown = [...new Set(places.map(({ country }) => country))].filter((country) => country !== null && countryOnMap(country) === null);
  // Not wrong, only plain: no land is told from the rest on their pictures (scripts/pictures/land.mjs, CALLED).
  if (unknown.length > 0) console.log(`The map does not know these countries by our names: ${unknown.join(', ')}`);
  rmSync(into, { recursive: true, force: true });
  mkdirSync(into, { recursive: true });
  const hands = Math.min(availableParallelism(), places.length);
  await Promise.all(
    Array.from({ length: hands }, (_, hand) => {
      const mine = places.filter((_one, at) => at % hands === hand);
      return new Promise((done, fail) => {
        new Worker(new URL(import.meta.url), { workerData: { places: mine, into } })
          .on('error', fail)
          .on('exit', (code) => (code === 0 ? done() : fail(new Error(`Drawing ended with ${code}`))));
      });
    }),
  );
  return places.length;
}

async function main() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY say where the catalogue is');
  const { unstable_startWorker } = await import('wrangler');
  const plain = (value) => ({ type: 'plain_text', value });
  const website = await unstable_startWorker({
    config: fileURLToPath(new URL('../build/server/wrangler.json', import.meta.url)),
    bindings: { SUPABASE_URL: plain(SUPABASE_URL), SUPABASE_ANON_KEY: plain(SUPABASE_ANON_KEY) },
    dev: { server: { port: 0 }, inspector: false, watch: false, logLevel: 'error', persist: false },
  });
  try {
    await website.ready;
    const answer = await fetch(new URL('/places.json', await website.url));
    if (!answer.ok) throw new Error(`/places.json answered ${answer.status}`);
    const started = performance.now();
    const drawn = await drawPictures({ file: await answer.json(), into: fileURLToPath(new URL('../build/client/pictures', import.meta.url)), some: process.argv.includes('--some') });
    console.log(`Drew the pictures of ${drawn} sites in ${Math.round((performance.now() - started) / 1000)} s.`);
  } finally {
    await website.dispose();
  }
}

if (!isMainThread) await drawInto(workerData.places, workerData.into);
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
