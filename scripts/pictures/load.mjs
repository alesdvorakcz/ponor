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

import { connectionConfig, inTransaction } from '../catalogue/db.mjs';
import { FILES, faultsOf, licenceUrl, readList, sourceOf } from './list.mjs';

const TYPES = {
  site_id: 'uuid', file: 'text', position: 'integer', width: 'integer', height: 'integer', top: 'integer', preview: 'text',
  kind: 'text', year: 'integer', author: 'text', licence: 'text', licence_url: 'text', source: 'text',
};
const COLUMNS = Object.keys(TYPES);
const KEPT = COLUMNS.filter((column) => column !== 'site_id' && column !== 'file');

/** What the list's places are in the catalogue, and the pictures it has. */
export async function readCatalogue(client, list) {
  const keys = list.flatMap(({ places }) => places);
  const { rows: places } = await client.query(
    `with recursive held as (
       select p.source || ':' || p.source_id as key, s.id, s.merged_into, 0 as hops
         from public.catalogue_provenance as p join public.dive_sites as s on s.id = p.place_id
        where p.place_table = 'dive_sites' and p.source || ':' || p.source_id = any ($1::text[])
       union all
       select h.key, s.id, s.merged_into, h.hops + 1 from held as h join public.dive_sites as s on s.id = h.merged_into where h.hops < 10
     )
     select h.key, h.id, h.hops, s.name, s.approved_at is not null and s.status = 'active' and s.deleted_at is null as shown
       from held as h join public.dive_sites as s on s.id = h.id where h.merged_into is null`,
    [keys],
  );
  const { rows: pictures } = await client.query(
    `select p.*, s.name from public.site_pictures as p join public.dive_sites as s on s.id = p.site_id`,
  );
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
    // The place's own picture first, then the ones of places merged into it; each file once.
    const ordered = [...its].sort((a, b) => a.place.hops - b.place.hops || a.one.slug.localeCompare(b.one.slug));
    let position = 0;
    for (const { one, place } of ordered) {
      const source = sourceOf(one.commons);
      const key = `${siteId} ${one.made.file}`;
      if (stays.has(key)) continue;
      if (takenOff.has(`${siteId} ${source}`)) {
        listed.takenOff.push(`${one.slug} (${place.name})`);
        continue;
      }
      const now = held.get(key);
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
