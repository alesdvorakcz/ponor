// Makes the files of the pictures on the list (#267):
//
//   node scripts/pictures/make.mjs --originals DIR [--again slug,…|all] [--only-fetch]
//
// An original is downloaded from Wikimedia Commons, or from where its entry says, once into DIR, which stays outside the repository, and every
// picture without its two files gets them in website/public/photos: a new one, and one made of another original.
// `--again` makes the named ones anew. What a page has to know of a file goes into the list as `made`, and the name it
// had before into `was`: the old file stays until the catalogue names the new one (README.md).
//
// Commons gives the sizes it has ready as
// fast as they are asked for, and of originals about one a minute before it makes one wait ten; a run cut short goes on
// where it ended.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeFile } from './file.mjs';
import { FILES, LIST, pictureOf, plainOf, readList } from './list.mjs';

const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const originals = option('--originals');
if (originals === undefined) throw new Error('say where the originals are kept: --originals DIR');
const again = (option('--again') ?? '').split(',');
const onlyFetch = argv.includes('--only-fetch');
/** The widths Commons keeps ready that are wide enough for a file (file.mjs). */
const READY = [1280, 1920];
const AGENT = { headers: { 'User-Agent': 'picture-maker/1.0' } };

mkdirSync(originals, { recursive: true });
mkdirSync(FILES, { recursive: true });

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// By its own name: an entry can be given another picture.
const keptAs = (one) => join(originals, encodeURIComponent(pictureOf(one)));

/** Where each picture is to be had: a size that Commons has ready, or the original when that is smaller. */
async function addressesOf(ones) {
  const found = new Map();
  for (const width of READY) {
    for (let at = 0; at < ones.length; at += 50) {
      const asked = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: String(width),
        titles: ones.slice(at, at + 50).map(({ commons }) => `File:${commons}`).join('|'),
      });
      const { query } = await (await fetch(`https://commons.wikimedia.org/w/api.php?${asked}`, AGENT)).json();
      for (const { title, imageinfo } of query.pages) {
        const [its] = imageinfo ?? [];
        if (its === undefined) throw new Error(`${title} is not on Commons`);
        const isReady = its.width > width;
        if (isReady || !found.has(title)) found.set(title, { url: isReady ? its.thumburl : its.url, isReady });
      }
    }
  }
  return ones.map((one) => ({ one, ...found.get(`File:${one.commons}`) }));
}

async function download({ one, url, isReady }) {
  for (let tries = 1; ; tries += 1) {
    const answer = await fetch(url, AGENT);
    if (answer.ok && (answer.headers.get('content-type') ?? '').startsWith('image/')) {
      writeFileSync(`${keptAs(one)}.part`, Buffer.from(await answer.arrayBuffer()));
      renameSync(`${keptAs(one)}.part`, keptAs(one));
      return wait(isReady ? 2000 : 55_000);
    }
    if (tries === 5) throw new Error(`${one.slug}: ${new URL(url).host} answered ${answer.status}`);
    await wait((Number(answer.headers.get('retry-after')) || tries * 5) * 1000);
  }
}

const list = readList();
for (const one of list) if (pictureOf(one) === undefined) throw new Error(`${one.slug}: say which picture it is, by \`commons\`, or by \`page\` and \`original\``);
const isMade = (one) => one.made?.of === pictureOf(one) && [one.made.file, plainOf(one.made.file)].every((file) => existsSync(join(FILES, file))) && !again.includes(one.slug) && !again.includes('all');
const toMake = list.filter((one) => !isMade(one));

const missing = toMake.filter((one) => !existsSync(keptAs(one)));
if (missing.length > 0) {
  const elsewhere = missing.filter((one) => one.commons === undefined).map((one) => ({ one, url: one.original, isReady: true }));
  const onCommons = missing.filter((one) => one.commons !== undefined);
  const all = [...elsewhere, ...(onCommons.length === 0 ? [] : await addressesOf(onCommons))];
  for (const one of [...all.filter(({ isReady }) => isReady), ...all.filter(({ isReady }) => !isReady)]) await download(one);
}

for (const one of onlyFetch ? [] : toMake) {
  const { bytes, plain, made: facts } = await makeFile(readFileSync(keptAs(one)), one);
  if (one.made !== undefined && one.made.file !== facts.file) one.was = [...(one.was ?? []), one.made.file];
  writeFileSync(join(FILES, facts.file), bytes);
  writeFileSync(join(FILES, plainOf(facts.file)), plain);
  one.made = { of: pictureOf(one), ...facts };
}
if (!onlyFetch) {
  writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
  console.log(`${toMake.length} made, ${list.length} on the list`);
}
