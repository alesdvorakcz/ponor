// Builders the catalogue tests share. Not a test file itself (no `.test.`), so importing it runs no
// tests twice. Everything here is invented: no real research result, whose quotes belong to the
// private research repo, ever enters this one.

/** A research result with every key scripts/research/schema.json requires; `over` replaces parts. */
export const result = (over = {}) => ({
  key: 'osm:node/1',
  osm: { id: 'node/1', name: 'Site', lat: 35.9, lon: 14.5, tags: { sport: 'scuba_diving' } },
  research_version: 1,
  researched_at: '2026-12-01T12:00:00.000Z',
  verdict: 'verified',
  notice: null,
  compact: {
    description: { text: 'A wreck on sand.', sources: [1] },
    alt_names: [],
    min_depth_m: 12,
    max_depth_m: 16,
    site_types: ['wreck'],
    entry: ['shore'],
    suitable_for: 'open_water',
    suitable_for_basis: ['f1'],
    water_body: 'ocean',
    wreck_sunk_year: 1942,
  },
  region: { id: null, proposal: null },
  details: {
    history: { text: 'Lost in 1942.', sources: [1] },
    highlights: [{ text: 'A swim-through.', sources: [1] }],
    hazards: [],
    visibility_min_m: 10,
    visibility_max_m: 25,
    current: 'mild',
    best_months: [6, 7, 8],
    water_temp_min_c: 15,
    water_temp_max_c: 26,
    variants: [],
    source_level: null,
    notice_text: null,
    sources: [{ n: 1, kind: 'article', url: 'https://example.org/a', title: 'A', publisher: 'Example', read_at: '2026-12-01' }],
  },
  facts: [
    {
      id: 'f1',
      field: 'max_depth_m',
      value: 16,
      scope: 'site',
      source: {
        n: 1,
        kind: 'article',
        url: 'https://example.org/a',
        final_url: null,
        title: 'A',
        publisher: 'Example',
        read_at: '2026-12-01',
      },
      evidence: 'the wreck lies at 16 m',
      evidence_check: 'found',
      published: true,
      unpublished_because: null,
    },
  ],
  review_notes: [{ kind: 'identity', note: 'The sources describe this place.' }],
  effort: { searches: 1, pages_read: 1, pages_unreadable: 0 },
  ...over,
});

/** An empty catalogue, in the shape `readState` (db.mjs) returns. */
export const emptyState = () => ({
  provenance: new Map(),
  places: new Map(),
  layersMeta: new Map(),
  details: new Map(),
  regions: new Map(),
  regionRefs: new Set(),
  foreignRegionRefs: new Set(),
  marks: new Map(),
  links: [],
});

const linksAfter = ({ upserts, deletes } = { upserts: [], deletes: [] }, before = []) => {
  const isIn = (rows) => (row) => rows.some((one) => one.center_id === row.center_id && one.site_id === row.site_id);
  return [...before.filter((row) => !isIn(upserts)(row) && !isIn(deletes)(row)), ...upserts.map((row) => ({ ...structuredClone(row), origin: 'research', removed_at: null }))];
};

/**
 * The state a database would hold after `plan` (planImport's) is written over `before` — a small
 * in-memory stand-in, so a test can run the import twice without Postgres.
 */
export const stateAfter = (plan, before = emptyState()) => {
  const state = {
    provenance: new Map(before.provenance),
    places: new Map([...before.places].map(([id, place]) => [id, structuredClone(place)])),
    layersMeta: new Map(before.layersMeta),
    details: new Map(before.details),
    regions: new Map(before.regions),
    regionRefs: new Set(before.regionRefs),
    foreignRegionRefs: new Set(before.foreignRegionRefs),
    marks: new Map([...before.marks].filter(([, notes]) => !notes.some((id) => plan.marks.includes(id)))),
    links: linksAfter(plan.links, before.links),
  };
  for (const { table, id, values } of plan.inserts) {
    if (state.places.has(id)) throw new Error(`${id} is there already`);
    state.places.set(id, { table, values: structuredClone(values), merged_into: null, deleted_at: null, approved: true });
  }
  for (const { id, values } of plan.updates) {
    Object.assign(state.places.get(id).values, structuredClone(values));
  }
  // `merge_place` (file 10): the one that stays is active, and those merged into the other go along (db.mjs). All
  // at once, so that a chain is refused in whatever order it comes.
  const merges = plan.merges ?? [];
  for (const { id, into } of merges) {
    const stays = state.places.get(into);
    if (stays?.values.status !== 'active' || (stays.deleted_at ?? null) !== null || merges.some((one) => one.id === into)) throw new Error(`${into} is not a public site`);
    if (state.places.get(id).values.status === 'merged') throw new Error(`${id} was merged before`);
  }
  for (const { id, into } of merges) {
    for (const [one, place] of state.places) {
      if (one !== id && place.merged_into !== id) continue;
      place.merged_into = into;
      place.values.status = 'merged';
    }
  }
  for (const key of plan.forgets ?? []) state.provenance.delete(key);
  for (const row of plan.provenance) {
    const key = `${row.source}:${row.source_id}`;
    const held = state.provenance.get(key);
    // As the database refuses it: a key never moves to another place, and no statement writes a row twice.
    if (held !== undefined && held.place_id !== row.place_id) throw new Error(`${key} would move to another place`);
    state.provenance.set(key, structuredClone(row));
  }
  if (new Set(plan.provenance.map((row) => `${row.source}:${row.source_id}`)).size !== plan.provenance.length) throw new Error('one provenance row twice in one run');
  for (const { siteId, details, facts, notes } of plan.layers) {
    if (details !== null) state.details.set(siteId, structuredClone(details));
    if (facts !== null) {
      const stamped = [...facts, ...notes][0];
      if (stamped === undefined) state.layersMeta.delete(siteId);
      else state.layersMeta.set(siteId, { researched_at: stamped.researched_at, research_version: stamped.research_version, clearable: true });
    }
  }
  return state;
};

const CENTRE_PAGE = 'https://kelp.example/';
/** A published fact of a centre's (scripts/research/centre-schema.json). */
export const centreFact = (field, value, over = {}) => ({
  field,
  value,
  quote: `${value}, as the page has it`,
  source: { url: CENTRE_PAGE, final_url: null, read_at: '2026-12-01' },
  evidence_check: 'found',
  published: true,
  unpublished_because: null,
  ...over,
});
/** A site a centre's page names. */
export const centreSite = (name, over = {}) => ({
  name,
  quote: `We dive ${name}`,
  url: `${CENTRE_PAGE}sites`,
  goes_there: true,
  abroad: false,
  max_depth_m: null,
  depth_quote: null,
  types: [],
  where: null,
  coordinates: null,
  evidence_check: 'found',
  published: true,
  unpublished_because: null,
  ...over,
});
export const deadWebsite = (url) => ({ kind: 'dead_website', date: null, quote: null, url, evidence_check: 'found', reason: 'http-404' });
/** A researched dive centre with every key its schema requires; `over` replaces parts. */
export const centreResult = (over = {}) => ({
  key: 'osm:node/5',
  osm: { id: 'node/5', name: 'Kelp Divers', lat: 35.9, lon: 14.5, tags: { amenity: 'dive_centre' } },
  research_version: 1,
  researched_at: '2026-12-01T12:00:00.000Z',
  found: true,
  found_because: 'The page names the centre and its street.',
  kind: 'dive_centre',
  website_proof: 'held',
  signs: [],
  facts: [],
  differs: [],
  sites: [],
  review_notes: [],
  effort: { searches: 1, pages_read: 1, pages_unreadable: 0, unreadable: [] },
  ...over,
});
