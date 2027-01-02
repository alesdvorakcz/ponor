// Gives the catalogue's places the pictures of the list (#267):
//
//   node --env-file=<file> scripts/pictures/load.mjs            what it would do
//   node --env-file=<file> scripts/pictures/load.mjs --write
//
// The connection is the catalogue import's (scripts/catalogue/README.md, *Set-up, once*), and so is the way it
// writes: all is read and decided before the transaction opens, and what phones pull by is stamped last. It adds,
// renews and deletes the rows that are its own (`origin` is `import`). A picture a person put on a place is never
// touched, and one an admin took off stays off, under another file name too.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import pg from 'pg';

import { connectionConfig, inTransaction, readState } from '../catalogue/db.mjs';
import { catalogueAfter } from '../catalogue/links.mjs';
import { FILES, faultsOf, licenceUrl, readList, sourceOf } from './list.mjs';

const TYPES = {
  site_id: 'uuid', file: 'text', position: 'integer', width: 'integer', height: 'integer', top: 'integer', preview: 'text',
  kind: 'text', year: 'integer', author: 'text', licence: 'text', licence_url: 'text', source: 'text',
};
const COLUMNS = Object.keys(TYPES);
const KEPT = COLUMNS.filter((column) => column !== 'site_id' && column !== 'file');

const NO_PLAN = { inserts: [], updates: [], provenance: [], forgets: [] };

/**
 * What the list's places are in the catalogue, and the pictures it has. A key is found as the import finds it
 * (`catalogueAfter`): an element drawn anew and a place from another source have theirs in the import's memory.
 * `own` is whether the place was filed under the key, and not merged with the one that was.
 */
export async function readCatalogue(client, list) {
  const state = await readState(client);
  const { placeOf, idOf, isActive } = catalogueAfter(state, NO_PLAN);
  const places = list.flatMap(({ places: keys }) =>
    keys.flatMap((key) => {
      const id = idOf(key, 'dive_sites') ?? placeOf(key, 'dive_sites');
      const held = state.places.get(id);
      return held === undefined ? [] : [{ key, id, own: placeOf(key, 'dive_sites') === id, name: held.values.name, shown: held.approved && held.deleted_at === null && isActive(id) }];
    }),
  );
  const { rows: pictures } = await client.query('select * from public.site_pictures');
  return { places, pictures };
}

/** What a run writes: whole rows, and the keys of the ones to delete. `listed` is what a person should hear of. */
export function planPictures(list, { places, pictures }) {
  const at = new Map(places.map((place) => [place.key, place]));
  const held = new Map(pictures.map((row) => [`${row.site_id} ${row.file}`, row]));
  const takenOff = new Set(pictures.filter((row) => row.removed_at !== null).map((row) => `${row.site_id} ${row.source}`));
  const listed = { unknown: [], hidden: [], takenOff: [], byPerson: [] };

  const wanted = new Map();
  for (const one of list) {
    for (const key of one.places) {
      const place = at.get(key);
      if (place === undefined) listed.unknown.push(`${one.slug} (${key})`);
      else if (!place.shown) listed.hidden.push(`${one.slug} (${place.name})`);
      else wanted.set(place.id, [...(wanted.get(place.id) ?? []), { one, place }]);
    }
  }

  const upserts = [];
  const stays = new Set();
  for (const [siteId, its] of wanted) {
    // What a person put there comes first. Then the place's own picture, then the ones of places merged into it;
    // each file once.
    const ordered = [...its].sort((a, b) => Number(b.place.own) - Number(a.place.own) || a.one.slug.localeCompare(b.one.slug));
    let position = Math.max(0, ...pictures.filter((row) => row.site_id === siteId && row.origin !== 'import').map((row) => row.position));
    for (const { one, place } of ordered) {
      const source = sourceOf(one);
      const key = `${siteId} ${one.made.file}`;
      if (stays.has(key)) continue;
      const now = held.get(key);
      // By the picture's page, which holds when its file is made anew, and by the file, which holds when the page moves.
      if (takenOff.has(`${siteId} ${source}`) || (now !== undefined && now.removed_at !== null)) {
        listed.takenOff.push(`${one.slug} (${place.name})`);
        continue;
      }
      if (now !== undefined && now.origin !== 'import') {
        listed.byPerson.push(`${one.slug} (${place.name})`);
        continue;
      }
      position += 1;
      const { file, width, height, top, preview } = one.made;
      const row = {
        site_id: siteId, file, position, width, height, top, preview,
        kind: one.kind, year: one.year ?? null, author: one.author ?? null,
        licence: one.licence, licence_url: licenceUrl(one.licence) ?? null, source,
      };
      stays.add(key);
      if (now === undefined || KEPT.some((column) => now[column] !== row[column])) upserts.push(row);
    }
  }
  const deletes = pictures
    .filter((row) => row.origin === 'import' && row.removed_at === null && !stays.has(`${row.site_id} ${row.file}`))
    .map(({ site_id, file }) => ({ site_id, file }));
  return { upserts, deletes, sites: wanted.size, listed };
}

const recordset = (columns) => `jsonb_to_recordset($1::jsonb) as r(${columns.map((column) => `${column} ${TYPES[column]}`).join(', ')})`;
const CHANGED = 'a picture changed since this run read it, so nothing was written: run it again';

/** Writes the plan, makes the lists of the sites it touches and stamps the changed ones for the phones. */
export async function writePictures(client, { upserts, deletes }) {
  if (upserts.length + deletes.length === 0) return { changed: 0, ms: 0 };
  return inTransaction(client, async (run, stamp) => {
    if (upserts.length > 0) {
      const { rowCount } = await run(
        `insert into public.site_pictures as p (${COLUMNS.join(', ')}, origin, created_at, updated_at)
         select ${COLUMNS.map((column) => `r.${column}`).join(', ')}, 'import', clock_timestamp(), clock_timestamp() from ${recordset(COLUMNS)}
         on conflict (site_id, file) do update set ${KEPT.map((column) => `${column} = excluded.${column}`).join(', ')}, updated_at = clock_timestamp()
          where p.origin = 'import' and p.removed_at is null`,
        JSON.stringify(upserts),
      );
      if (rowCount !== upserts.length) throw new Error(CHANGED);
    }
    if (deletes.length > 0) {
      const { rowCount } = await run(
        `delete from public.site_pictures as p using ${recordset(['site_id', 'file'])}
          where p.site_id = r.site_id and p.file = r.file and p.origin = 'import' and p.removed_at is null`,
        JSON.stringify(deletes),
      );
      if (rowCount !== deletes.length) throw new Error(CHANGED);
    }
    const sites = [...new Set([...upserts, ...deletes].map(({ site_id }) => site_id))];
    const { rows } = await run(
      'select id from public.refresh_site_pictures(array(select value::uuid from jsonb_array_elements_text($1::jsonb))) as changed (id)',
      JSON.stringify(sites),
    );
    await stamp('dive_sites', rows.map(({ id }) => id));
    return { changed: rows.length };
  });
}

const SAID = {
  unknown: 'on the list, and no place of the catalogue',
  hidden: 'of a place nobody is shown',
  takenOff: 'taken off by an admin, and left off',
  byPerson: 'put there by a person, and left as they are',
};
const sentence = (plan) =>
  [
    `${plan.sites} places have a picture. ${plan.upserts.length} to write, ${plan.deletes.length} to take away.`,
    ...Object.entries(plan.listed).flatMap(([what, items]) => (items.length === 0 ? [] : [`${items.length} ${SAID[what]}: ${items.join(', ')}`])),
  ].join('\n');

async function main(argv, env) {
  const list = readList();
  const faults = faultsOf(list, (file) => existsSync(join(FILES, file)));
  if (faults.length > 0) {
    console.error(`${faults.join('\n')}\nNothing was written.`);
    return 1;
  }
  let client;
  try {
    client = new pg.Client(connectionConfig(env));
    // A connection that ends by itself is told here as well as by the query that waits, whose words are the ones to
    // print. With nobody listening Node would stop on it, before they are.
    client.on('error', () => {});
    await client.connect();
  } catch (error) {
    // Never the connection string, nor the host a driver puts into its words.
    console.error(`${error.code ?? error.message}: no connection. Nothing was written.`);
    return 1;
  }
  try {
    const plan = planPictures(list, await readCatalogue(client, list));
    console.log(sentence(plan));
    if (!argv.includes('--write')) {
      console.log('Nothing was written: say --write.');
      return 0;
    }
    const { changed, ms } = await writePictures(client, plan);
    console.log(`Written in ${(ms / 1000).toFixed(1)} s: ${changed} places changed for the phones.`);
    return 0;
  } catch (error) {
    console.error(`${error.message}${error.outcomeUnknown ? '' : ' Nothing was written.'}`);
    return 1;
  } finally {
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
