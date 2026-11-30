#!/usr/bin/env node
// Measure what OpenStreetMap holds as dive centres and dive sites (#76 step 1), and estimate
// the size of the catalogue every phone would download.
//
//   node scripts/osm/measure.mjs                       fetch from Overpass (takes 2–3 minutes)
//   node scripts/osm/measure.mjs --input saved.json    read a saved Overpass response
//
// The query is `dive-features.overpassql`, next to this file. Which elements count is in
// `classify.mjs`. The size estimate builds each row with `pull_changes`' keys. A column is
// filled only where the OSM tag is copied as is; everything else is null or []. Researched
// descriptions add about 2 MB (DESIGN.md §5).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

import { classifyOsmTags, displayName } from './classify.mjs';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'ponor-osm-measure/1.0';
const TIMEOUT_MS = 600_000;

const fail = (message) => {
  console.error(`Overpass: ${message}`);
  process.exit(1);
};

const loadResponse = async () => {
  const inputAt = process.argv.indexOf('--input');
  if (inputAt !== -1) {
    const file = process.argv[inputAt + 1];
    if (file === undefined) {
      console.error('--input needs a file: node scripts/osm/measure.mjs --input saved.json');
      process.exit(1);
    }
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  const query = readFileSync(new URL('./dive-features.overpassql', import.meta.url), 'utf8');
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error) => fail(`request failed: ${error.message}`));
  if (!response.ok) fail(`answered HTTP ${response.status}`);
  return response.json();
};

const position = (element) =>
  element.lat !== undefined
    ? { latitude: element.lat, longitude: element.lon }
    : element.center
      ? { latitude: element.center.lat, longitude: element.center.lon }
      : null;

const syncColumns = () => ({
  id: randomUUID(),
  created_by: null,
  status: 'active',
  merged_into: null,
  created_at: '2026-11-30T12:00:00.000Z',
  updated_at: '2026-11-30T12:00:00.000Z',
  deleted_at: null,
});

const centreRow = (tags, where) => ({
  name: displayName(tags),
  country: 'XX',
  ...where,
  website: tags.website ?? tags['contact:website'] ?? null,
  address: tags['addr:full'] ?? tags['addr:street'] ?? null,
  phone: tags.phone ?? tags['contact:phone'] ?? null,
  email: tags.email ?? tags['contact:email'] ?? null,
  opening_hours: tags.opening_hours ?? null,
  services: [],
  agencies: [],
  description: tags.description ?? null,
  ...syncColumns(),
});

// The other names the README's mapping takes, split on `;`, without the name itself or repeats.
const ALT_NAME_KEYS = ['alt_name', 'name:en', 'loc_name', 'int_name', 'short_name', 'old_name', 'official_name'];
const altNames = (tags) => {
  const own = (displayName(tags) ?? '').trim().toLowerCase();
  const seen = new Set([own]);
  return ALT_NAME_KEYS.flatMap((key) => (tags[key] ?? '').split(';'))
    .map((name) => name.trim())
    .filter((name) => name !== '' && !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()));
};

const siteRow = (tags, where) => ({
  name: displayName(tags),
  country: 'XX',
  ...where,
  salinity: null,
  water_body: null,
  entry: [],
  max_depth_m: null,
  altitude_m: null,
  site_types: [],
  suitable_for: null,
  alt_names: altNames(tags),
  description: tags.description ?? null,
  wreck_name: null,
  wreck_sunk_year: null,
  ...syncColumns(),
});

const megabytes = (bytes) => (bytes / 1e6).toFixed(2);

const main = async () => {
  const data = await loadResponse();
  if (typeof data.remark === 'string' && data.remark.includes('runtime error')) fail(data.remark);
  const elements = data.elements;
  // Nowhere on Earth has no dive places: an empty answer is a failed query, not a measurement.
  if (!Array.isArray(elements) || elements.length === 0) fail('returned no elements');

  const counts = { centre: 0, site: 0, wreck_candidate: 0, skip: 0 };
  const unnamed = { centre: 0, site: 0 };
  let noPosition = 0;
  let fromDiveLinks = 0;
  let withWiki = 0;
  const rows = { centre: [], site: [] };

  for (const element of elements) {
    const tags = element.tags ?? {};
    const where = position(element);
    if (where === null) {
      noPosition += 1;
      continue;
    }
    const kind = classifyOsmTags(tags);
    if (kind === 'centre' || kind === 'site') {
      if (displayName(tags) === null) {
        unnamed[kind] += 1;
        continue;
      }
      rows[kind].push(kind === 'centre' ? centreRow(tags, where) : siteRow(tags, where));
      if (kind === 'site' && (tags.source ?? '').includes('dive-links.com')) fromDiveLinks += 1;
      if (kind === 'site' && (tags.wikidata || tags.wikipedia)) withWiki += 1;
    }
    counts[kind] += 1;
  }

  const catalogue = [...rows.centre, ...rows.site];
  const json = Buffer.from(JSON.stringify(catalogue));
  console.log(`OSM data as of: ${data.osm3s?.timestamp_osm_base ?? 'unknown'}`);
  console.log(`elements: ${elements.length}`);
  console.log(`skipped (no coordinates): ${noPosition}`);
  console.log(`centres: ${rows.centre.length} (plus ${unnamed.centre} unnamed, not counted)`);
  console.log(`sites: ${rows.site.length} (plus ${unnamed.site} unnamed, not counted)`);
  console.log(`  of which from dive-links.com: ${fromDiveLinks}`);
  console.log(`  of which with a Wikipedia/Wikidata link: ${withWiki}`);
  console.log(`charted wreck candidates (research decides): ${counts.wreck_candidate}`);
  console.log(`not dive places: ${counts.skip}`);
  console.log(
    `catalogue rows: ${catalogue.length}; pull JSON: ${megabytes(json.length)} MB; gzip: ${megabytes(gzipSync(json).length)} MB`,
  );
};

await main();
