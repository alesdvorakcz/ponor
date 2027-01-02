// Run with `node --test 'scripts/pictures/*.test.mjs'`. The last cases need a throwaway Postgres with every file of
// supabase/migrations applied, named by PONOR_TEST_DATABASE_URL (scripts/catalogue/testing-db.mjs), and are skipped
// without one, as in CI.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import sharp from 'sharp';

import { freshCatalogue, integration } from '../catalogue/testing-db.mjs';
import { makeFile, TOP, WIDEST } from './file.mjs';
import { FILES, faultsOf, licenceUrl, plainOf, readList, sourceOf } from './list.mjs';
import { planPictures, readCatalogue, writePictures } from './load.mjs';

const entry = (over = {}) => ({
  slug: 'yongala',
  places: ['osm:node/1'],
  commons: 'Yongala (ship, 1903).jpg',
  kind: 'photo',
  author: 'Allan C. Green',
  licence: 'public_domain',
  made: { of: 'Yongala (ship, 1903).jpg', file: 'yongala-aaaaaaaa.webp', width: 1320, height: 1152, top: 370, preview: 'UklGRg==' },
  ...over,
});

// ---- the list itself -----------------------------------------------------------------------------

test('the list has no fault, and every file on it is there', () => {
  assert.deepEqual(faultsOf(readList(), (file) => existsSync(join(FILES, file))), []);
});

test('no file stands at ponor.app/photos without its author and licence on the list', () => {
  const listed = new Set(readList().flatMap(({ made, was = [] }) => [made.file, ...was].flatMap((file) => [file, plainOf(file)])));
  assert.deepEqual(readdirSync(FILES).filter((file) => !listed.has(file)), []);
});

test('each file is what the list says it is', async () => {
  for (const { slug, made } of readList()) {
    const bytes = readFileSync(join(FILES, made.file));
    const { format, width, height } = await sharp(bytes).metadata();
    assert.deepEqual({ format, width, height }, { format: 'webp', width: made.width, height: made.height }, slug);
    assert.equal(made.file, `${slug}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.webp`);
    const plain = await sharp(join(FILES, plainOf(made.file))).metadata();
    assert.deepEqual([plain.format, plain.width, plain.height], ['webp', made.width, made.height - made.top], `${slug}, plain`);
    // The same picture, looked at small and under the part that comes out of the blurred top.
    const under = Math.ceil(made.width * 0.11);
    const seen = (path, top) =>
      sharp(path).extract({ left: 0, top: top + under, width: made.width, height: made.height - made.top - under }).resize(24, 16, { fit: 'fill' }).greyscale().raw().toBuffer();
    const [one, other] = await Promise.all([seen(bytes, made.top), seen(join(FILES, plainOf(made.file)), 0)]);
    const apart = one.reduce((sum, value, at) => sum + Math.abs(value - other[at]), 0) / one.length;
    assert.ok(apart < 4, `${slug}'s plain file is another picture: ${apart.toFixed(1)}`);
    assert.ok(made.width <= WIDEST && made.top === Math.round(made.width * TOP), `${slug} has another shape`);
    assert.ok(made.preview.length < 600, `${slug}'s preview is ${made.preview.length} characters, on every phone`);
  }
});

test('the pages ask for the plain picture by the name it is made under', async () => {
  const { plainFile } = await import('../../src/domain/sitePictures.ts');
  for (const { made } of readList()) assert.equal(plainFile(made.file), plainOf(made.file));
});

const there = () => true;
const said = (over, list = [entry(over)]) => faultsOf(list, there);

test('a fault of the list is said by name', () => {
  assert.deepEqual(said({}), []);
  assert.match(said({ licence: 'CC BY-NC 4.0' })[0], /yongala: its licence, CC BY-NC 4.0, is not one we may use/);
  assert.match(said({ licence: undefined })[0], /is not one we may use/);
  assert.match(said({ licence: 'CC BY-SA 3.0', author: undefined })[0], /asks for the author/);
  assert.match(said({ places: [] })[0], /no place/);
  assert.match(said({ places: ['Yongala'] })[0], /no source key/);
  assert.match(said({ kind: 'satellite' })[0], /is no kind/);
  assert.match(said({ year: '1911' })[0], /is no year/);
  assert.match(said({ edges: [0, 40, 0, 0] })[0], /edges are not/);
  assert.match(said({ made: undefined })[0], /no file was made/);
  assert.match(said({ commons: 'Another.jpg' })[0], /its file was made of another picture/);
  assert.match(faultsOf([entry()], () => false)[0], /is not in website/);
  assert.match(faultsOf([entry()], (file) => !file.includes('plain'))[0], /yongala-aaaaaaaa-plain\.webp is not in website/);
  assert.match(said({}, [entry(), entry({ places: ['osm:node/2'] })])[0], /same slug/);
  assert.match(said({}, [entry(), entry({ slug: 'other' })])[0], /osm:node\/1 has yongala already/);
});

test('a licence has the address of its own text', () => {
  assert.equal(licenceUrl('CC BY-SA 4.0'), 'https://creativecommons.org/licenses/by-sa/4.0/');
  assert.equal(licenceUrl('CC BY 2.5'), 'https://creativecommons.org/licenses/by/2.5/');
  assert.equal(licenceUrl('CC BY-SA 3.0 de'), 'https://creativecommons.org/licenses/by-sa/3.0/de/');
  assert.equal(licenceUrl('CC0'), 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.equal(licenceUrl('public_domain'), undefined);
  for (const no of ['CC BY-NC 4.0', 'CC BY-ND 4.0', 'GFDL', '', undefined]) assert.equal(licenceUrl(no), null);
});

test('a picture leads to its own page, on Commons or elsewhere', () => {
  assert.equal(sourceOf({ commons: 'Yongala (ship, 1903).jpg' }), 'https://commons.wikimedia.org/wiki/File:Yongala_(ship,_1903).jpg');
  assert.equal(sourceOf({ commons: '"Bull" & ä?.jpg' }), 'https://commons.wikimedia.org/wiki/File:%22Bull%22_%26_%C3%A4%3F.jpg');
  assert.equal(sourceOf({ page: 'https://example.org/cave/', original: 'https://example.org/files/cave.jpg' }), 'https://example.org/cave/');
});

test('a picture from elsewhere names its page and its file, and is not on Commons as well', () => {
  const [page, original] = ['https://example.org/cave/', 'https://example.org/files/cave.jpg'];
  const elsewhere = (over) => said({ commons: undefined, page, original, made: { ...entry().made, of: original }, ...over });
  assert.deepEqual(elsewhere({}), []);
  assert.match(elsewhere({ page: undefined })[0], /no file on Commons, and no page and original elsewhere/);
  assert.match(elsewhere({ original: undefined })[0], /no file on Commons, and no page and original elsewhere/);
  assert.match(elsewhere({ page: 'http://example.org/cave/' })[0], /no file on Commons, and no page and original elsewhere/);
  assert.match(elsewhere({ commons: 'Cave.jpg' })[0], /on Commons and elsewhere/);
  assert.match(elsewhere({ made: entry().made })[0], /its file was made of another picture/);
  assert.match(said({ commons: '' })[0], /no file on Commons/);
});

// ---- the file ------------------------------------------------------------------------------------

/** A picture whose left half is one colour and right half another, with a line of a third at the bottom. */
const drawn = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: '#c03020' } })
    .composite([
      { input: { create: { width: Math.round(width / 2), height, channels: 3, background: '#2040c0' } }, left: 0, top: 0 },
      { input: { create: { width, height: Math.round(height / 10), channels: 3, background: '#10c040' } }, left: 0, top: height - Math.round(height / 10) },
    ])
    .png()
    .toBuffer();
const colourAt = async (bytes, x, y) => {
  const { data } = await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return [...data];
};
const near = (a, b, by = 24) => a.every((value, at) => Math.abs(value - b[at]) <= by);

test('the whole picture stands under its blurred top, and a wide one is made no wider than a phone', async () => {
  const { bytes, made } = await makeFile(await drawn(2000, 1000), { slug: 'x' });
  assert.deepEqual([made.width, made.top, made.height], [1320, 370, 370 + 660]);
  assert.ok(near(await colourAt(bytes, 20, 800), [0x20, 0x40, 0xc0]) && near(await colourAt(bytes, 1300, 800), [0xc0, 0x30, 0x20]), 'its sides were cut');
  assert.ok(near(await colourAt(bytes, 660, 1020), [0x10, 0xc0, 0x40]), 'its foot was cut');
  const [r, g, b] = await colourAt(bytes, 20, 5);
  assert.ok(r + g + b < 200, 'the top is not dark enough for light words');
});

test('the plain picture is the picture alone, its first line as clear as its last', async () => {
  const { plain, made } = await makeFile(await drawn(2000, 1000), { slug: 'x' });
  const { width, height } = await sharp(plain).metadata();
  assert.deepEqual([width, height], [made.width, made.height - made.top]);
  for (const y of [1, 300]) assert.ok(near(await colourAt(plain, 20, y), [0x20, 0x40, 0xc0]) && near(await colourAt(plain, 1300, y), [0xc0, 0x30, 0x20]), `line ${y} is not the picture’s own`);
  assert.ok(near(await colourAt(plain, 660, height - 5), [0x10, 0xc0, 0x40]), 'its foot was cut');
});

test('the bar’s words can be read over a white sky', async () => {
  const sky = await sharp({ create: { width: 1000, height: 600, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const { bytes, made } = await makeFile(sky, { slug: 'x' });
  const light = (channels) => channels.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  // The dark theme's ink on the lower edge of a 13-point word in the middle of the bar, on a phone 430 points wide.
  const under = light(await colourAt(bytes, 500, made.top - Math.round((16 * 1000) / 430)));
  const contrast = (light([0xf0, 0xf5, 0xf8]) + 0.05) / (under + 0.05);
  assert.ok(contrast >= 4.5, `${contrast.toFixed(2)} to 1`);
});

test('a small picture stays as small as it is', async () => {
  const { made } = await makeFile(await drawn(360, 254), { slug: 'x' });
  assert.deepEqual([made.width, made.top, made.height], [360, 101, 355]);
});

test('a tall picture is cut to its focus', async () => {
  const original = await drawn(1000, 2000);
  const foot = await makeFile(original, { slug: 'x', focus: 1 });
  assert.deepEqual([foot.made.width, foot.made.height - foot.made.top], [1000, 806]);
  assert.ok(near(await colourAt(foot.bytes, 500, foot.made.height - 20), [0x10, 0xc0, 0x40]), 'the focus is not its foot');
  const head = await makeFile(original, { slug: 'x', focus: 0 });
  assert.ok(!near(await colourAt(head.bytes, 500, head.made.height - 20), [0x10, 0xc0, 0x40]), 'the focus is not its head');
});

test('a scan’s edges go first, and the picture’s shape is what is left', async () => {
  const { bytes, made } = await makeFile(await drawn(1000, 1000), { slug: 'x', edges: [0, 50, 10, 0] });
  // The left half without the line at the foot: 500 by 900, and of that no more than 403 high.
  assert.deepEqual([made.width, made.height - made.top], [500, 403]);
  assert.ok(near(await colourAt(bytes, 490, made.height - 5), [0x20, 0x40, 0xc0]), 'the right half or the foot is still there');
});

test('the name is another for another picture, and the same for the same', async () => {
  const [one, same, other] = await Promise.all([drawn(400, 300), drawn(400, 300), drawn(400, 280)].map(async (original) => (await makeFile(await original, { slug: 'x' })).made));
  assert.match(one.file, /^x-[0-9a-f]{8}\.webp$/);
  assert.equal(one.file, same.file);
  assert.notEqual(one.file, other.file);
  assert.equal((await sharp(Buffer.from(one.preview, 'base64')).metadata()).width, 24);
});

// ---- what a run decides --------------------------------------------------------------------------

const site = (key, id, over = {}) => ({ key, id, own: true, name: `Site ${id}`, shown: true, ...over });
const rowOf = (over = {}) => ({
  site_id: 's1', file: 'yongala-aaaaaaaa.webp', position: 1, width: 1320, height: 1152, top: 370, preview: 'UklGRg==', kind: 'photo', year: null,
  author: 'Allan C. Green', licence: 'public_domain', licence_url: null, source: sourceOf({ commons: 'Yongala (ship, 1903).jpg' }), origin: 'import', removed_at: null, name: 'Site s1', ...over,
});

test('a new picture is written whole, and the same one again is not', () => {
  const catalogue = { places: [site('osm:node/1', 's1')], pictures: [] };
  const plan = planPictures([entry()], catalogue);
  const { origin: _origin, removed_at: _removed, name: _name, ...row } = rowOf();
  assert.deepEqual(plan.upserts, [row]);
  assert.deepEqual(planPictures([entry()], { ...catalogue, pictures: [rowOf()] }).upserts, []);
  assert.equal(planPictures([entry({ year: 1910 })], { ...catalogue, pictures: [rowOf()] }).upserts.length, 1);
});

test('a picture that left the list leaves its place, and a person’s does not', () => {
  const pictures = [rowOf(), rowOf({ file: 'theirs.webp', origin: 'person', source: 'https://example.com' })];
  assert.deepEqual(planPictures([], { places: [], pictures }).deletes, [{ site_id: 's1', file: 'yongala-aaaaaaaa.webp' }]);
});

test('what an admin took off stays off, made anew under another name too', () => {
  const pictures = [rowOf({ removed_at: new Date() })];
  const made = { ...entry().made, file: 'yongala-bbbbbbbb.webp' };
  for (const list of [[entry()], [entry({ made })]]) {
    const plan = planPictures(list, { places: [site('osm:node/1', 's1')], pictures });
    assert.deepEqual([plan.upserts, plan.deletes, plan.listed.takenOff], [[], [], ['yongala (Site s1)']]);
  }
});

test('a picture from elsewhere leads to its page, and stays off when that page moves', () => {
  const original = 'https://example.org/files/cave.jpg';
  const cave = (page) => entry({ commons: undefined, page, original, made: { ...entry().made, of: original } });
  const places = [site('osm:node/1', 's1')];
  const [row] = planPictures([cave('https://example.org/cave/')], { places, pictures: [] }).upserts;
  assert.equal(row.source, 'https://example.org/cave/');
  const pictures = [rowOf({ source: row.source, removed_at: new Date() })];
  for (const page of ['https://example.org/cave/', 'https://example.org/cave']) {
    const plan = planPictures([cave(page)], { places, pictures });
    assert.deepEqual([plan.upserts, plan.deletes, plan.listed.takenOff], [[], [], ['yongala (Site s1)']], page);
  }
});

test('a merged place’s picture comes after the survivor’s own, and one both have comes once', () => {
  const own = entry({ slug: 'zulu', places: ['osm:node/2'], commons: 'Zulu.jpg', made: { ...entry().made, file: 'zulu-aaaaaaaa.webp' } });
  const both = entry({ places: ['osm:node/1', 'osm:node/3'] });
  const places = [site('osm:node/1', 's2', { own: false }), site('osm:node/2', 's2'), site('osm:node/3', 's2', { own: false })];
  const { upserts } = planPictures([both, own], { places, pictures: [] });
  assert.deepEqual(upserts.map(({ file, position }) => [file, position]), [['zulu-aaaaaaaa.webp', 1], ['yongala-aaaaaaaa.webp', 2]]);
});

test('a picture a person put there stays before the list’s', () => {
  const pictures = [rowOf({ file: 'theirs.webp', origin: 'person', source: 'https://example.com', position: 3 })];
  const plan = planPictures([entry()], { places: [site('osm:node/1', 's1')], pictures });
  assert.deepEqual(plan.upserts.map(({ position }) => position), [4]);
  assert.deepEqual(plan.deletes, []);
});

test('a place nobody knows or is shown is said, and gets nothing', () => {
  const plan = planPictures([entry({ places: ['osm:node/1', 'osm:node/9'] })], { places: [site('osm:node/1', 's1', { shown: false })], pictures: [rowOf()] });
  assert.deepEqual([plan.listed.unknown, plan.listed.hidden, plan.upserts], [['yongala (osm:node/9)'], ['yongala (Site s1)'], []]);
  assert.equal(plan.deletes.length, 1);
});

// ---- over a database -----------------------------------------------------------------------------

/** A place's id on our own list of other sources, which is not its id in the catalogue. */
const OURS = '26700000-0000-4000-a000-000000000003';
const S = (n) => `26700000-0000-4000-9000-${String(n).padStart(12, '0')}`;

test('a run writes the lists the phones pull, and the next one nothing', integration, async () => {
  const client = await freshCatalogue();
  try {
    await client.query(
      `insert into public.dive_sites (id, name, status, approved_at, approved_via, updated_at, merged_into)
       values ($2, 'Survivor', 'active', now(), 'import', '2026-01-01', null), ($1, 'Merged', 'merged', now(), 'import', '2026-01-01', $2), ($3, 'Alone', 'active', now(), 'import', '2026-01-01', null)`,
      [S(1), S(2), S(3)],
    );
    // As the import leaves them: an element drawn anew remembers the one before it, and a place of another source is
    // filed under that source's id, with ours beside it.
    await client.query(
      `insert into public.catalogue_provenance (source, source_id, place_table, place_id, last_values) values
         ('osm', 'node/11', 'dive_sites', $1, '{"drawn_from": ["node/1"]}'), ('osm', 'node/2', 'dive_sites', $2, '{}'),
         ('wikidata', 'Q1', 'dive_sites', $3, jsonb_build_object('our_id', $4::text))`,
      [S(1), S(2), S(3), OURS],
    );
    const list = [
      entry(),
      entry({ slug: 'zulu', places: ['osm:node/2', `site:${OURS}`], commons: 'Zulu.jpg', licence: 'CC BY 4.0', year: 1899, made: { ...entry().made, file: 'zulu-aaaaaaaa.webp' } }),
    ];
    const filesOf = async (id) => (await client.query(`select jsonb_path_query_array(pictures, '$[*].file') as files from public.dive_sites where id = $1`, [id])).rows[0].files;

    const first = planPictures(list, await readCatalogue(client, list));
    assert.deepEqual([first.upserts.length, first.listed.unknown], [3, []]);
    assert.equal((await writePictures(client, first)).changed, 2);
    assert.deepEqual(await filesOf(S(2)), ['zulu-aaaaaaaa.webp', 'yongala-aaaaaaaa.webp']);
    assert.deepEqual(await filesOf(S(1)), []);
    const { rows } = await client.query(`select pictures -> 0 as picture, updated_at > now() - interval '1 minute' as stamped from public.dive_sites where id = $1`, [S(3)]);
    assert.deepEqual(rows[0], {
      picture: { file: 'zulu-aaaaaaaa.webp', width: 1320, height: 1152, top: 370, preview: 'UklGRg==', kind: 'photo', year: 1899, author: 'Allan C. Green', licence: 'CC BY 4.0', licence_url: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Zulu.jpg' },
      stamped: true,
    });

    const second = planPictures(list, await readCatalogue(client, list));
    assert.deepEqual([second.upserts, second.deletes], [[], []]);
    assert.equal((await writePictures(client, second)).changed, 0);

    await client.query(`select public.set_site_picture($1, 'zulu-aaaaaaaa.webp', false)`, [S(3)]);
    const third = planPictures([list[0]], await readCatalogue(client, [list[0]]));
    assert.deepEqual(third.deletes, [{ site_id: S(2), file: 'zulu-aaaaaaaa.webp' }], 'the row an admin took off is the admin’s');
    await writePictures(client, third);
    assert.deepEqual([await filesOf(S(2)), await filesOf(S(3))], [['yongala-aaaaaaaa.webp'], []]);
  } finally {
    await client.end();
  }
});
