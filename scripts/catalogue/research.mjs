// Research results as the rows of #91's research tables (#76 step 3).
//
// A result (`ponor-research/sites/*.json`, scripts/research/schema.json) holds three layers: the
// compact values (values.mjs), the rich detail a phone fetches on demand (`dive_site_details`), and
// what only the server keeps — every fact with its evidence (`dive_site_facts`) and research's doubts
// for the admin (`dive_site_review_notes`). This file turns a result into those rows and says when the
// stored ones are out of date.
import Ajv2020 from 'ajv/dist/2020.js';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { sameValue } from './fields.mjs';

const schema = JSON.parse(readFileSync(new URL('../research/schema.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true }).compile(schema);

/**
 * Every result in `dir`, each checked by `problemOf`, which says what is wrong with one or null. One bad file
 * stops the import: a result the research tool should never have written is a bug to look at, not a place to
 * skip quietly. A folder that does not exist yet holds no results.
 */
export const readFolder = (dir, problemOf) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
      } catch (error) {
        throw new Error(`${name}: not JSON (${error.message})`);
      }
      const problem = problemOf(parsed);
      if (problem !== null) throw new Error(`${name}: ${problem}`);
      return parsed;
    });
};

/** Every site's result in `dir`, each checked against the schema. */
export const readResults = (dir) =>
  readFolder(dir, (result) => {
    if (validate(result)) return null;
    const [first] = validate.errors;
    return `${first.instancePath || '/'} ${first.message}`;
  });

const DETAIL_KEYS = [
  'history',
  'highlights',
  'hazards',
  'visibility_min_m',
  'visibility_max_m',
  'current',
  'best_months',
  'water_temp_min_c',
  'water_temp_max_c',
  'variants',
  'source_level',
  'notice_text',
  'sources',
];

/** Distinct numbers, smallest first. */
const ascending = (numbers) => [...new Set(numbers)].sort((a, b) => a - b);

/**
 * The numbers of the sources behind each researched field (#93), keyed by research's own field names,
 * so the page decides which fields make a row: the description's from the compact part, every other
 * field's from its published facts, and `suitable_for`'s from the facts our rating rests on
 * (`suitable_for_basis`, which the finish only lets name published facts). A field no source backs is
 * left out.
 */
export const fieldSourcesOf = (result) => {
  const published = result.facts.filter((fact) => fact.published === true);
  const byField = new Map();
  for (const fact of published) byField.set(fact.field, [...(byField.get(fact.field) ?? []), fact.source.n]);
  const basis = new Set(result.compact.suitable_for_basis);
  const out = {};
  const description = ascending(result.compact.description?.sources ?? []);
  if (description.length > 0) out.description = description;
  for (const [field, numbers] of byField) out[field] = ascending(numbers);
  const suitable = ascending(published.filter((fact) => basis.has(fact.id)).map((fact) => fact.source.n));
  if (suitable.length > 0) out.suitable_for = suitable;
  return out;
};

/**
 * The `field_sources` keys that stand for a column of the compact catalogue, and that column. The page
 * shows the place's value there, which is not research's where the admin's correction is kept, or where
 * research found none and OSM's stands. Every other key is a field of the detail, research's own.
 */
export const COMPACT_SOURCE_COLUMNS = {
  description: 'description',
  alt_name: 'alt_names',
  min_depth_m: 'min_depth_m',
  max_depth_m: 'max_depth_m',
  site_types: 'site_types',
  entry: 'entry',
  water_body: 'water_body',
  suitable_for: 'suitable_for',
  wreck_sunk_year: 'wreck_sunk_year',
};

/**
 * `dive_site_details`' columns for one result, without the site id. `decided(column)` says whether the
 * place holds the value research decided for a compact column (planImport knows); a key standing for one
 * it does not is left out of `field_sources`, so no sources are credited with a value they did not give.
 */
export const detailsRow = (result, decided = () => true) => ({
  ...Object.fromEntries(DETAIL_KEYS.map((key) => [key, result.details[key]])),
  field_sources: Object.fromEntries(
    Object.entries(fieldSourcesOf(result)).filter(
      ([key]) => !Object.hasOwn(COMPACT_SOURCE_COLUMNS, key) || decided(COMPACT_SOURCE_COLUMNS[key]),
    ),
  ),
  researched_at: result.researched_at,
  research_version: result.research_version,
});

/** One moment however it is spelled: a result's ISO string, the database's Date or its own string. */
export const sameInstant = (a, b) =>
  (a === null || a === undefined || b === null || b === undefined)
    ? sameValue(a, b)
    : new Date(a).getTime() === new Date(b).getTime();

/** Whether the stored detail (or its absence) differs from what the result says. */
export const detailsDiffer = (stored, row) =>
  stored === null ||
  stored === undefined ||
  Object.entries(row).some(([key, value]) =>
    key === 'researched_at' ? !sameInstant(stored[key], value) : !sameValue(stored[key], value),
  );

/** `dive_site_facts`' rows for one result, without the site id. */
export const factRows = (result) =>
  result.facts.map((fact) => ({
    fact_key: fact.id,
    field: fact.field,
    value: fact.value,
    scope: fact.scope,
    source: fact.source,
    evidence: fact.evidence,
    evidence_check: fact.evidence_check,
    published: fact.published,
    unpublished_because: fact.unpublished_because,
    research_version: result.research_version,
    researched_at: result.researched_at,
  }));

/**
 * `dive_site_review_notes`' rows for one result. The two stamps mark them as research's (a note the
 * admin writes has neither) and say which pass wrote them, as a fact's do.
 */
export const noteRows = (result) =>
  result.review_notes.map((note) => ({
    kind: note.kind,
    note: note.note,
    research_version: result.research_version,
    researched_at: result.researched_at,
  }));

/**
 * Whether a site's facts and research notes must be reloaded: nothing is stored (a first import, or
 * the reset cleared them), or the stored ones come from another research pass. `storedMeta` is the
 * stamps of what is stored, read from the facts, or from research's notes when there are no facts.
 */
export const layersStale = (storedMeta, result) =>
  storedMeta === undefined ||
  storedMeta === null ||
  !sameInstant(storedMeta.researched_at, result.researched_at) ||
  storedMeta.research_version !== result.research_version;
