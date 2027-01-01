// Makes the files of the pictures on the list (#267):
//
//   node scripts/pictures/make.mjs --originals DIR [--again slug,…|all] [--only-fetch]
//
// An original is downloaded from Wikimedia Commons once into DIR, which stays outside the repository, and every
// picture without a file of its own gets one in website/public/photos: a new one, and one whose `commons` was changed.
// `--again` makes the named ones anew. What a page has to know of a file goes into the list as `made`, and the name it
// had before into `was`: the old file stays until the catalogue names the new one (README.md). Commons allows a request every few seconds and then makes one wait ten
// minutes, so all of them take a quarter of an hour; a run cut short goes on where it ended.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeFile } from './file.mjs';
import { FILES, LIST, readList } from './list.mjs';

const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const originals = option('--originals');
if (originals === undefined) throw new Error('say where the originals are kept: --originals DIR');
const again = (option('--again') ?? '').split(',');
const onlyFetch = argv.includes('--only-fetch');
/** One of the widths Commons keeps ready. It answers with the original where that is narrower. */
const ASKED = 1920;
const PACE = 3000;

mkdirSync(originals, { recursive: true });
mkdirSync(FILES, { recursive: true });

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function originalOf(one) {
  // By its own name: an entry can be given another picture.
  const kept = join(originals, encodeURIComponent(one.commons));
  if (existsSync(kept)) return readFileSync(kept);
  const address = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(one.commons)}`;
  for (let tries = 1; ; tries += 1) {
    // A width over the original's is refused for some files, so those are asked for as they are.
    const answer = await fetch(tries % 2 === 1 ? `${address}?width=${ASKED}` : address, { headers: { 'User-Agent': 'picture-maker/1.0' } });
    if (answer.ok && (answer.headers.get('content-type') ?? '').startsWith('image/')) {
      const bytes = Buffer.from(await answer.arrayBuffer());
      writeFileSync(`${kept}.part`, bytes);
      renameSync(`${kept}.part`, kept);
      await wait(PACE);
      return bytes;
    }
    if (tries === 6) throw new Error(`${one.slug}: Commons answered ${answer.status}`);
    // Commons says how long to wait when it was asked too often.
    await wait((Number(answer.headers.get('retry-after')) || tries * 3) * 1000);
  }
}

const list = readList();
let made = 0;
for (const one of list) {
  if (onlyFetch) {
    await originalOf(one);
    continue;
  }
  const isMade = one.made?.of === one.commons && existsSync(join(FILES, one.made.file));
  if (isMade && !again.includes(one.slug) && !again.includes('all')) continue;
  const { bytes, made: facts } = await makeFile(await originalOf(one), one);
  if (one.made !== undefined && one.made.file !== facts.file) one.was = [...(one.was ?? []), one.made.file];
  writeFileSync(join(FILES, facts.file), bytes);
  one.made = { of: one.commons, ...facts };
  made += 1;
}
if (!onlyFetch) {
  writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
  console.log(`${made} made, ${list.length} on the list`);
}
