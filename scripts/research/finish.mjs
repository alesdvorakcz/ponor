// The finish: the one gate between a writer's texts and the file #76 step 3 imports. It trusts
// nothing it was handed: the check is re-run from the draft and the cache, and a text is refused
// when it leans on a source no published fact backs, breaks a cap, or repeats a source's words.
import Ajv2020 from 'ajv/dist/2020.js';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkDraft, validateDraft } from './check.mjs';
import { loadDomainLists } from './domains.mjs';
import { cachedPage } from './page.mjs';
import { fileOf, readsFile, repoPaths, researchRepo } from './paths.mjs';
import { findEntry, uncommittedSites } from './state.mjs';
import { normalise, spelling, wordRuns } from './text.mjs';

export const RESEARCH_VERSION = 1;
export const COPY_RUN_WORDS = 8;

const SUITABLE_FOR = ['open_water', 'advanced', 'experienced', 'technical'];
const CAPS = { description: 600, history: 600, line: 255, highlights: 6, hazards: 6, altNames: 10, regionName: 255 };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const schema = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
const validateSchema = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true }).compile(schema);

// ---- the texts ------------------------------------------------------------------------------

function textErrors(where, t, cap, allowedSources) {
  if (!isObject(t)) return [`${where} must be an object { text, sources } or null`];
  const errors = [];
  if (typeof t.text !== 'string' || t.text.trim() === '') errors.push(`${where}.text must be a non-empty string (use null for no text)`);
  else if (t.text.length > cap) errors.push(`${where}.text has ${t.text.length} characters; the most is ${cap}`);
  if (!Array.isArray(t.sources) || t.sources.length === 0) errors.push(`${where} must cite at least one source`);
  else {
    for (const n of t.sources) {
      if (!allowedSources.has(n)) errors.push(`${where} cites source ${n}, which has no published fact`);
    }
  }
  return errors;
}

// Runs against the checked numbering: the writer saw checked.json, not the renumbered result.
export function validateTexts(texts, checked, regions) {
  if (!isObject(texts)) return ['the texts are not a JSON object'];
  const errors = [];
  const published = checked.facts.filter((f) => f.published);
  const sources = new Set(published.map((f) => f.source));
  const ids = new Set(published.map((f) => f.id));

  for (const [name, cap] of [['description', CAPS.description], ['history', CAPS.history], ['notice_text', CAPS.line], ['source_level', CAPS.line]]) {
    const t = texts[name] ?? null;
    if (t !== null) errors.push(...textErrors(name, t, cap, sources));
  }
  for (const [name, max] of [['highlights', CAPS.highlights], ['hazards', CAPS.hazards]]) {
    const list = texts[name] ?? [];
    if (!Array.isArray(list)) errors.push(`${name} must be an array`);
    else {
      if (list.length > max) errors.push(`${name} has ${list.length} entries; the most is ${max}`);
      list.forEach((t, i) => errors.push(...textErrors(`${name}[${i}]`, t, CAPS.line, sources)));
    }
  }

  const suitable = texts.suitable_for ?? null;
  const basis = texts.suitable_for_basis ?? [];
  if (suitable !== null && !SUITABLE_FOR.includes(suitable)) errors.push(`suitable_for must be one of ${SUITABLE_FOR.join('/')} or null`);
  if (!Array.isArray(basis)) errors.push('suitable_for_basis must be an array of fact ids');
  else {
    if (suitable !== null && basis.length === 0) errors.push('suitable_for needs suitable_for_basis: the published facts it rests on');
    if (suitable === null && basis.length > 0) errors.push('suitable_for_basis is given without suitable_for');
    for (const id of basis) if (!ids.has(id)) errors.push(`suitable_for_basis names fact "${id}", which is not published`);
  }

  const region = texts.region ?? null;
  if (region !== null) {
    const keys = isObject(region) ? Object.keys(region) : [];
    const shape = 'region must be null, { id } alone or { proposal: { name, countries } } alone, not both';
    if (!isObject(region) || keys.length !== 1 || !['id', 'proposal'].includes(keys[0])) errors.push(shape);
    else if (keys[0] === 'id') {
      if (!regions.some((r) => r.id === region.id)) errors.push(`region id "${region.id}" is not in regions.json`);
    } else if (!isObject(region.proposal)) errors.push(shape);
    else {
      const { name, countries } = region.proposal;
      if (typeof name !== 'string' || name.trim() === '' || name.length > CAPS.regionName) errors.push(`region proposal name must be 1-${CAPS.regionName} characters`);
      if (!Array.isArray(countries) || countries.length === 0 || !countries.every((c) => typeof c === 'string' && /^[A-Z]{2}$/.test(c))) {
        errors.push('region proposal countries must be a non-empty list of two-letter upper-case codes');
      }
    }
  }

  const alt = texts.alt_names ?? [];
  if (!Array.isArray(alt)) errors.push('alt_names must be an array');
  else {
    if (alt.length > CAPS.altNames) errors.push(`alt_names has ${alt.length} entries; the most is ${CAPS.altNames}`);
    const given = new Set(published.filter((f) => f.field === 'alt_name').map((f) => normalise(String(f.value))));
    for (const name of alt) {
      if (typeof name !== 'string' || name.trim() === '') errors.push('alt_names entries must be non-empty strings');
      else if (name.length > CAPS.line) errors.push(`alt name "${name}" is longer than ${CAPS.line} characters`);
      else if (checked.values.name && spelling(name) === spelling(checked.values.name)) errors.push(`alt name "${name}" is the site's corrected name`);
      else if (!given.has(normalise(name))) errors.push(`alt name "${name}" is not given by a published alt_name fact`);
    }
  }
  return errors;
}

// ---- the copy guard -------------------------------------------------------------------------

function textsToGuard(texts) {
  const out = [];
  const one = (where, t) => {
    if (t && typeof t.text === 'string') out.push([where, t.text]);
  };
  one('description', texts.description);
  one('history', texts.history);
  (Array.isArray(texts.highlights) ? texts.highlights : []).forEach((t, i) => one(`highlights[${i}]`, t));
  (Array.isArray(texts.hazards) ? texts.hazards : []).forEach((t, i) => one(`hazards[${i}]`, t));
  one('notice_text', texts.notice_text);
  one('source_level', texts.source_level);
  return out;
}

// Eight words in a row is more than a coincidence of vocabulary: it is the source's own sentence.
export function copyGuard(texts, quotes, pages) {
  const haystacks = [...quotes, ...pages].map(asHaystack);
  return textsToGuard(texts).flatMap(([where, text]) => copiedRuns(text, haystacks).map((run) => `${where}: "${run}"`));
}

/** A source's words as `copiedRuns` searches them. */
export const asHaystack = (text) => ` ${normalise(text)} `;

/** The runs of COPY_RUN_WORDS words a text of ours shares with a source. */
export const copiedRuns = (text, haystacks) =>
  [...wordRuns(text, COPY_RUN_WORDS)].filter((run) => haystacks.some((h) => h.includes(` ${run} `)));

// ---- the result -----------------------------------------------------------------------------

/**
 * The pages the reader could not read for a site (#129), one entry per URL with the first reason
 * given, in the order they were tried. A line a crash cut short is skipped; no file is none.
 */
export function readUnreadable(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const seen = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(e) || typeof e.url !== 'string' || !e.url || typeof e.reason !== 'string' || !e.reason) continue;
    if (!seen.has(e.url)) seen.set(e.url, { url: e.url, reason: e.reason });
  }
  return [...seen.values()];
}

export function assemble(checked, texts, { researchedAt, version, unreadable = [] }) {
  const publishedFacts = checked.facts.filter((f) => f.published);
  const publishedNs = new Set(publishedFacts.map((f) => f.source));
  const kept = checked.sources.filter((s) => publishedNs.has(s.n));
  const renumber = new Map(kept.map((s, i) => [s.n, i + 1]));
  // Every number in a result is unique: sources only unpublished facts cite come after the kept ones.
  checked.sources.filter((s) => !publishedNs.has(s.n)).forEach((s, i) => renumber.set(s.n, kept.length + i + 1));
  const sourceOf = new Map(checked.sources.map((s) => [s.n, s]));
  const nOf = (n) => renumber.get(n) ?? n;

  const text = (t) => {
    if (!t) return null;
    return { text: t.text, sources: [...new Set(t.sources.map(nOf))].sort((a, b) => a - b) };
  };
  const list = (ts) => (ts ?? []).filter(Boolean).map(text);

  const factSource = (n) => {
    const s = sourceOf.get(n);
    return {
      n: nOf(n),
      kind: s.kind,
      url: s.url,
      final_url: s.final_url ?? null,
      title: s.title,
      publisher: s.publisher,
      read_at: s.read_at ?? null,
    };
  };

  const v = checked.values;
  const region = texts.region ?? null;
  const proposal = region?.proposal ?? null;
  const review_notes = checked.review_notes.map(({ kind, note }) => ({ kind, note }));
  // The researcher's account of why this is the place it describes is for the admin's queue too.
  if (typeof checked.identity_note === 'string' && checked.identity_note.trim() !== '') {
    review_notes.unshift({ kind: 'identity', note: checked.identity_note });
  }
  if (proposal) {
    review_notes.push({ kind: 'region', note: `Proposed region: ${proposal.name} (${proposal.countries.join(', ')})` });
  }

  return {
    key: checked.key,
    osm: {
      // Null for a place a diver added, which has no element there (#148).
      id: checked.key.startsWith('osm:') ? checked.key.slice('osm:'.length) : null,
      name: checked.entry.name ?? null,
      lat: checked.entry.lat,
      lon: checked.entry.lon,
      tags: checked.entry.tags ?? {},
    },
    research_version: version,
    researched_at: researchedAt,
    verdict: checked.verdict,
    notice: checked.notice,
    compact: {
      // The name research corrected the place's to; null when that one stands.
      name: v.name ?? null,
      description: text(texts.description),
      alt_names: texts.alt_names ?? [],
      min_depth_m: v.min_depth_m ?? null,
      max_depth_m: v.max_depth_m ?? null,
      site_types: v.site_types ?? [],
      entry: v.entry ?? [],
      suitable_for: texts.suitable_for ?? null,
      suitable_for_basis: texts.suitable_for_basis ?? [],
      water_body: v.water_body ?? null,
      wreck_sunk_year: v.wreck_sunk_year ?? null,
    },
    region: { id: region?.id ?? null, proposal },
    details: {
      history: text(texts.history),
      highlights: list(texts.highlights),
      hazards: list(texts.hazards),
      visibility_min_m: v.visibility_min_m ?? null,
      visibility_max_m: v.visibility_max_m ?? null,
      current: v.current ?? null,
      best_months: v.best_months ?? [],
      water_temp_min_c: v.water_temp_min_c ?? null,
      water_temp_max_c: v.water_temp_max_c ?? null,
      variants: checked.variants.map((variant) => ({
        field: variant.field,
        values: variant.values.map((x) => ({ value: x.value, sources: x.sources.map(nOf).sort((a, b) => a - b) })),
      })),
      source_level: text(texts.source_level),
      notice_text: text(texts.notice_text),
      sources: kept.map((s) => ({
        n: nOf(s.n),
        kind: s.kind,
        url: s.final_url ?? s.url,
        title: s.title,
        publisher: s.publisher,
        read_at: s.read_at,
      })),
    },
    facts: checked.facts.map((f) => ({
      id: f.id,
      field: f.field,
      value: f.value,
      scope: f.scope,
      source: factSource(f.source),
      evidence: f.evidence,
      evidence_check: f.evidence_check,
      published: f.published,
      unpublished_because: f.unpublished_because,
      // Why research renamed the place (#129); only a name fact has one.
      ...(f.reason !== undefined ? { reason: f.reason } : {}),
    })),
    // Where its pages put the place (#236); most give no position.
    ...(checked.positions?.length > 0 ? { positions: checked.positions } : {}),
    review_notes,
    effort: {
      searches: checked.effort.searches,
      pages_read: checked.effort.pages_read,
      pages_unreadable: checked.effort.pages_unreadable,
      unreadable,
    },
  };
}

export function schemaErrors(result) {
  if (validateSchema(result)) return [];
  return validateSchema.errors.map((e) => `schema: ${e.instancePath || '/'} ${e.message}`);
}

// ---- CLI ------------------------------------------------------------------------------------

const USAGE = 'usage: node scripts/research/finish.mjs <key> [--repo DIR]';

function readJson(file, { optional = false } = {}) {
  try {
    return { data: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (err) {
    if (err.code === 'ENOENT') return optional ? { data: null } : { error: `file not found: ${file}` };
    return { error: `cannot read ${file}: ${err.message}` };
  }
}

async function main(argv) {
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo') i++;
    else rest.push(argv[i]);
  }
  const key = rest.find((arg) => !arg.startsWith('--'));
  if (!key) {
    console.error(USAGE);
    return 2;
  }
  const repo = researchRepo({ argv, env: process.env, cwd: process.cwd() });
  const paths = repoPaths(repo);
  const file = fileOf(key);
  const fail = (errors) => {
    console.log(JSON.stringify({ key, errors }));
    return 1;
  };

  let entry;
  try {
    entry = findEntry(repo, key);
  } catch (error) {
    return fail([error.message]);
  }
  if (!entry) return fail([`${key} is not in the queue of ${repo}`]);

  const draft = readJson(path.join(paths.work, `${file}.draft.json`));
  if (draft.error) return fail([draft.error]);
  const draftErrors = validateDraft(draft.data, entry);
  if (draftErrors.length) return fail(draftErrors);
  const texts = readJson(path.join(paths.work, `${file}.texts.json`));
  if (texts.error) return fail([texts.error]);
  const regionsFile = readJson(paths.regions, { optional: true });
  if (regionsFile.error) return fail([regionsFile.error]);
  const regions = regionsFile.data ?? [];
  if (!Array.isArray(regions)) return fail([`${paths.regions} must be an array`]);

  let result;
  try {
    // The finish never touches the network: a page the cache does not hold is unreadable here.
    const pageOf = async (url) => cachedPage(url, paths.cache) ?? { url, unreadable: 'not-cached' };
    const checked = await checkDraft({
      draft: draft.data,
      entry,
      pageOf,
      lists: loadDomainLists(),
      today: new Date().toISOString().slice(0, 10),
    });

    const errors = validateTexts(texts.data, checked, regions);
    const quotes = checked.facts.map((f) => f.evidence);
    const pages = draft.data.sources.map((s) => cachedPage(s.url, paths.cache)?.text).filter((t) => typeof t === 'string');
    // The writer reads OSM's tags in the checked file too, and a tag's text is often copied from a page.
    pages.push(...Object.values(checked.entry.tags ?? {}).filter((t) => typeof t === 'string'));
    if (isObject(texts.data)) {
      for (const hit of copyGuard(texts.data, quotes, pages)) errors.push(`copied from a source, ${hit}`);
    }
    if (errors.length) return fail(errors);

    result = assemble(checked, texts.data, {
      researchedAt: new Date().toISOString(),
      version: RESEARCH_VERSION,
      unreadable: readUnreadable(readsFile(paths.work, key)),
    });
    const problems = schemaErrors(result);
    if (problems.length) return fail(problems);
  } catch (err) {
    return fail([`finish failed: ${err.message}`]);
  }

  mkdirSync(paths.sites, { recursive: true });
  const out = path.join(paths.sites, `${file}.json`);
  const temp = `${out}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(result, null, 2) + '\n');
  renameSync(temp, out);
  for (const ext of ['draft', 'checked', 'texts', 'claim']) rmSync(path.join(paths.work, `${file}.${ext}.json`), { force: true });
  rmSync(readsFile(paths.work, key), { force: true });

  console.log(JSON.stringify({
    key,
    verdict: result.verdict,
    published: result.facts.filter((f) => f.published).length,
    uncommitted: uncommittedSites(repo),
  }));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
