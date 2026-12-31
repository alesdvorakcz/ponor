// The import's decisions (#76 step 3): which places are new, what changes on the others, and what
// the run declines and lists. Pure: it takes what the sources say (`desired`, built by import.mjs)
// and what the catalogue holds (`state`, read by db.mjs), and returns a plan db.mjs writes.
//
// THE RULE (DESIGN.md §5), field by field, for a place imported before. `E` is what the last run
// wrote — the sources' last values laid over each other as the import lays them; `T` is what the
// sources say now; `C` is what the place holds.
//   C = E            nobody touched it since → take T
//   C ≠ E, T = C     the sources came round to the correction → nothing to do
//   C ≠ E, T = E     a correction, the sources unchanged → keep C, list it
//   C ≠ E, T ≠ both  both changed → keep C, list it, and file T as a suggestion (#54)
// For a place moved since, T's country and region are those of where it is now, not of OSM's position.
// An OSM change under a value research set is listed and filed too, with OSM's value; an OSM change to
// what the place or research already says is no disagreement. A place's filed fields of one run go into
// one suggestion in the review queue (`plan.suggestions`, in the queue's names: a position as
// latitude/longitude), for the admin to apply or reject. A source's last values then advance to what it
// said this run, a filed field's included: the next run files nothing for it until the source changes
// it again, and a rejected suggestion is a kept correction from then on. A field no suggestion may
// propose (fields.mjs `SITE_SUGGESTIBLE`), or a position the sources no longer give, is listed and
// marked held instead: its last value is held, so it is listed again on every run rather than seen
// once and lost. A corrected name (#118) is measured from the name OSM had when the site was
// researched, so one OSM changed since is filed even at the first import; once a run has applied the
// correction, from OSM's last value as well, which that filing advanced.
//
// WHERE A PLACE IS FROM (#236). Most are OpenStreetMap's. One it does not have comes from the list of other
// sources (others.mjs), with its own id and its source's word, and the same rule decides it, the list
// standing where OpenStreetMap does below. Only what the list says otherwise than a correction is never filed:
// the queue calls what the import files OpenStreetMap's. A place both have is one: it follows
// OpenStreetMap, and keeps a provenance row for the list too (`beneath`), by which the next run knows it. On
// top of every source stands THE OWNER'S WORD (`owner`), kept as a provenance row of its own: a pin the owner
// confirmed outranks OpenStreetMap's, and OpenStreetMap moving its own is listed and filed as a change under
// research's value is. What they said of a doubted pin makes the place verified too (beside.mjs).
//
// A PLACE A DIVER ADDED has a result only when the admin marked it *Research first* (#148). The same
// rule decides it, with nothing as what the last run wrote before the first: research fills in what the
// place does not hold (fields.mjs `FOUND_FIELDS`) and keeps up what it filled in. A value somebody else
// gave the place is its own, also where research says the same: no later pass moves it, and nothing is
// remembered of research for it. Nothing is filed either — the queue calls what the import files
// OpenStreetMap's — so a disagreement is only listed. A place still in review gets the research, for the
// admin to read, and no change to its row, which is its creator's until it is public.
import { capValues } from './caps.mjs';
import { FOUND_FIELDS, IDENTITY_FIELDS, SET_FIELDS, fieldsOf, isCountryCode, sameValue, suggestibleOf } from './fields.mjs';
import { detailsDiffer, detailsRow, factRows, layersStale, noteRows } from './research.mjs';
import { saysSame } from '../research/centre-values.mjs';
import { OTHER_SOURCES, withPage } from './others.mjs';
import { JOIN_METRES, metres } from './same-place.mjs';
import { builtFromOsm, correctName, correctedFrom, laid, withOwner } from './values.mjs';

/**
 * OSM's values for these are ours, not a mapper's claim about the place: `research` is our dive-links
 * marker, `status` is always `active`, `region_id` is the region list's answer for the position and
 * `source` says the place came from OSM (#93). A change under research's value there is nothing to
 * suggest. A place imported before `source` existed has none in its last values: the per-field rule
 * takes the word where the place holds none, and where *Applying #93* already wrote it the sources say
 * what the place holds — either way nothing is listed, and the last values learn it.
 */
const OWN_MARKERS = ['region_id', 'research', 'source', 'status'];

const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);

/** Whether research's value decides field `f` when research said `values`. */
const researchWins = (f, values) => values !== null && values !== undefined && !IDENTITY_FIELDS.includes(f) && !isEmpty(values[f]);

const sameRecord = (a, b) => {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  return [...keys].every((key) => sameValue(a?.[key], b?.[key]));
};

/** Whether a value is none of `others`. */
const differsFromAll = (value, others) => others.every((other) => !sameValue(value, other));

/** Whether a source's `value` for `f` may be filed: a field a suggestion may propose, never a position removed. */
const fileable = (table, f, value) => suggestibleOf(table).includes(f) && !(f === 'location' && isEmpty(value));

/** Filed values as a suggestion carries them: a position as `latitude`/`longitude`, as a diver's (file 6). */
const asSuggested = (proposed) => {
  const fields = {};
  for (const [f, value] of Object.entries(proposed)) {
    if (f === 'location') Object.assign(fields, { latitude: value.latitude, longitude: value.longitude });
    else fields[f] = value ?? null;
  }
  return fields;
};

/** `values` with the fields in `held` put back to what `last` held for them. */
const holding = (values, last, held) => {
  const out = { ...values };
  for (const f of held) out[f] = last?.[f] ?? null;
  return out;
};

/**
 * Whether the place holds the value research decided for `column`: research's value decides it (it
 * found one), and the place keeps what the import writes (`target`), not an admin's correction. Against
 * the import's value rather than research's raw one, so other names merged with OSM's still count.
 */
const decidedBy = (research, target, final) => (column) =>
  researchWins(column, research) && sameValue(final[column], target[column]);

/**
 * The research layers to write for one researched site: the detail when it differs from what is
 * stored, facts and research's notes when the stored ones come from another pass (or none are stored).
 * `decided` is `decidedBy`'s answer for the place, which keeps `field_sources` to research's values.
 */
const layersFor = (siteId, result, state, isNew, decided) => {
  const row = detailsRow(result, decided);
  const facts = factRows(result);
  const notes = noteRows(result);
  if (isNew) return { siteId, details: row, facts, notes };
  const meta = state.layersMeta.get(siteId);
  const details = detailsDiffer(state.details.get(siteId), row) ? row : null;
  // A result with no facts and no notes has nothing to load, and over nothing a reload could clear —
  // no facts, no open research note — it has nothing to do at all (a closed note stays either way).
  const reload = layersStale(meta, result) && (facts.length > 0 || notes.length > 0 || meta?.clearable === true);
  if (details === null && !reload) return null;
  return { siteId, details, facts: reload ? facts : null, notes: reload ? notes : null };
};

/** Why the research of a place a diver added cannot go to it, or null: only a public place or one in review takes it. */
const notTaken = (place) => {
  if (place === undefined) return 'not in the catalogue';
  if (place.deleted_at !== null && place.deleted_at !== undefined) return 'deleted';
  const { status } = place.values;
  if (status === 'merged') return 'merged into another place';
  if (place.approved ? ['active', 'hidden'].includes(status) : status === 'pending') return null;
  return 'private';
};

/**
 * What research found on a place a diver added, laid over what it holds. `last` is what research said
 * at the last import, `{}` before the first. Returns the values to write, the fields where research says
 * something else than the place does (`differs`), and what to remember of research for the next pass
 * (`said`). A value the place has from somebody else is remembered as none of research's, also where
 * research says the same: no pass wrote it, so no later one may change it.
 */
const fillIn = (held, found, last) => {
  const values = { ...held };
  const differs = [];
  const said = { ...found };
  // What research wrote stays research's while the place holds it, and once somebody has taken it out.
  const keep = (f) => {
    said[f] = isEmpty(held[f]) || sameValue(held[f], last[f]) ? (last[f] ?? null) : null;
  };
  const differ = (f) => {
    differs.push(f);
    keep(f);
  };
  for (const f of FOUND_FIELDS) {
    if (sameValue(held[f], found[f])) {
      keep(f);
      continue;
    }
    const untouched = isEmpty(held[f]) ? isEmpty(last[f]) : sameValue(held[f], last[f]);
    if (untouched) values[f] = found[f];
    else if (!isEmpty(found[f])) differ(f);
  }
  // One end of the depth may be the diver's and the other research's: a range that ends above where it
  // starts is neither's.
  const { min_depth_m: min, max_depth_m: max } = values;
  if (!isEmpty(min) && !isEmpty(max) && min > max) {
    for (const f of ['max_depth_m', 'min_depth_m']) {
      if (sameValue(values[f], held[f])) continue;
      values[f] = held[f];
      differ(f);
    }
  }
  return { values, differs, said };
};

/** A run's provenance rows of one kind by the place they are of: a joined place's research has one, whichever source it was filed under. */
const rowsByPlace = (state, source) => new Map([...state.provenance.values()].filter((row) => row.source === source).map((row) => [row.place_id, row]));

/**
 * Whether a place the catalogue does not hold goes in: not one research calls no dive site, and a charted
 * wreck or a place of another source only once research has verified it, or doubted only its pin and the owner
 * said where it is; nor a centre they said does not belong. A documented ban is shown, whatever else research
 * could not confirm (DESIGN.md §5).
 */
export const goesIn = ({ kind, research, result, owner }) =>
  research?.status !== 'hidden' &&
  owner?.status !== 'hidden' &&
  (!['wreck_candidate', 'other'].includes(kind) || result?.verdict === 'verified' || result?.notice === 'prohibited' || owner?.research === 'verified');

/** The fields in the order a place's are decided: its position first, for what follows from it. */
const inOrder = (table) => {
  const first = ['location', 'country'];
  return [...first, ...fieldsOf(table).filter((f) => !first.includes(f))];
};

/**
 * @param desired [{ table, sourceId, kind, osm, research, result, gone?, source?, id?, beneath?, owner?, aside? }] —
 *   every named, positioned OSM place, with its research values and result when there is one; `gone` for a
 *   marked site OSM no longer has, whose `osm` are its last values. A place of another source has its word in
 *   `source`, what the list says in `osm` and its id in `id`. One that both have is OSM's, with the list's row
 *   `beneath` ({ source, sourceId, values }) and the list's `id` for a new one. `formerly`, on a place of the
 *   list, on `beneath` or on an element redrawn, is the row the place had under a key it no longer has. `memo`
 *   is what the row of a place of the list remembers beside its values (beside.mjs). `owner` holds the fields
 *   the owner decided, null when they took their word back; without it nothing was said, and the last stands.
 * @param state the catalogue as db.mjs `readState` reads it
 * @param newId a UUIDv7 maker
 * @param lookUp { countryAt(location), regionAt(location, country) }, for a place whose position was
 *   corrected: its country and region follow from where it is now, not from where OSM has it
 * @param own [{ id, research, result }] — the results of places divers added, by our own id (#148)
 * @param notes what `withState` found and nothing here decides: `listed`, by list, and `onTheList`, every
 *   place of the list of other sources as `<source>:<its id>`
 */
export const planImport = (desired, state, newId, lookUp, own = [], notes = { listed: {}, onTheList: new Set() }) => {
  const plan = {
    inserts: [],
    updates: [],
    provenance: [],
    layers: [],
    suggestions: [],
    // Provenance keys of a source a place is not from after all (#236).
    forgets: [],
    // The admin's *Research first* notes this run's results answer (#148).
    marks: [],
    listed: {
      keptCorrections: [],
      bothChanged: [],
      osmUnderResearch: [],
      vanished: [],
      kindChanged: [],
      missingPlace: [],
      skippedNo: [],
      skippedWreck: [],
      waitingUnclear: [],
      waitingSamePlace: [],
      samePlaceTwice: [],
      joined: [],
      banAside: [],
      idTaken: [],
      leftTheList: [],
      answersUnused: [],
      hiddenByResearch: [],
      leftOut: [],
      linksNoSite: [],
      linksPrinted: [],
      tombstoned: [],
      merged: [],
      likelyRekeyed: [],
      regionByResearch: [],
      renamedByResearch: [],
      diverDiffers: [],
      diverNo: [],
      diverSkipped: [],
      ...notes.listed,
    },
    counts: {
      noRegion: 0,
      divers: { filled: 0, unchanged: 0, inReview: 0 },
      dive_sites: { inserted: 0, updated: 0, unchanged: 0 },
      dive_centers: { inserted: 0, updated: 0, unchanged: 0 },
    },
  };

  /** An imported site's region in the report: none, or research's where its position would give another. */
  const reportRegion = (id, sourceId, held, research, byPosition) => {
    if (isEmpty(held)) plan.counts.noRegion += 1;
    else if (sameValue(held, research ?? null) && !sameValue(held, byPosition)) plan.listed.regionByResearch.push({ id, sourceId });
  };

  /**
   * One disagreement on field `f` of `place` ({ table, id, sourceId }), in `list`. `value` is filed in
   * the place's suggestion (`proposed`, field → value) where a suggestion may propose it and this run
   * files no other value for the field. Otherwise the item is marked held. Returns whether it was filed: the
   * caller holds the last value of one that was not. The queue calls what it holds OpenStreetMap's, so what
   * the list says is held. What the owner decided (`owners`) is neither filed nor held: it is remembered, and
   * the place's value is a correction of it from then on.
   */
  const disagree = (list, place, proposed, f, value, owners = false) => {
    if (owners) {
      plan.listed[list].push({ id: place.id, sourceId: place.sourceId, field: f });
      return true;
    }
    const files = !(f in proposed) && !OTHER_SOURCES.includes(place.source) && fileable(place.table, f, value);
    if (files) proposed[f] = value;
    plan.listed[list].push({ id: place.id, sourceId: place.sourceId, field: f, ...(files ? {} : { held: true }) });
    return files;
  };

  /** The place's one suggestion of this run, when anything was filed for it. */
  const fileFor = (place, proposed) => {
    if (Object.keys(proposed).length === 0) return;
    plan.suggestions.push({ table: place.table, placeId: place.id, sourceKey: place.sourceId, fields: asSuggested(proposed) });
  };

  /**
   * One site's research layers, and with a pass the catalogue does not hold yet the admin's mark on it.
   * A mark set after the stored pass asks for the next one, so it stays.
   */
  const load = (siteId, result, decided) => {
    const layers = layersFor(siteId, result, state, false, decided);
    if (layers !== null) plan.layers.push(layers);
    const stored = state.details.get(siteId)?.researched_at ?? null;
    if (stored === null || new Date(result.researched_at) > new Date(stored)) plan.marks.push(...(state.marks.get(siteId) ?? []));
  };

  /**
   * The key a layer's row of a place gets. A source's id can come back to another place (an element restored
   * after it was drawn anew, a line's id put right), while the row stays with the place it was made for: then
   * the place's own id, which nothing else ever is.
   */
  const layerKey = (layer, key, id) => ((state.provenance.get(`${layer}:${key}`)?.place_id ?? id) === id ? key : id);
  // A site's research and a centre's are rows of two words: one element can have been both.
  const layerOf = (table) => (table === 'dive_centers' ? 'centre_research' : 'research');
  const researchOf = { dive_sites: rowsByPlace(state, 'research'), dive_centers: rowsByPlace(state, 'centre_research') };
  const ownerOf = rowsByPlace(state, 'owner');

  for (const want of desired) {
    // `osm` and what is named after it are the place's source's: OpenStreetMap's, or the list's for a place
    // it does not have.
    const { table, sourceId, osm, research, result, source = 'osm', beneath = null, formerly, memo } = want;
    if (osm === null || osm === undefined || typeof osm !== 'object') throw new Error(`${sourceId}: no OSM values`);
    const leadProv = state.provenance.get(`${source}:${sourceId}`);
    const beneathProv = beneath === null ? undefined : state.provenance.get(`${beneath.source}:${beneath.sourceId}`);
    // A place just joined is known by the other source's row, whose last values the last run wrote.
    const osmProv = leadProv ?? formerly ?? beneathProv ?? beneath?.formerly;
    const osmNew = capValues(table, osm);
    const resNew = research === null ? null : capValues(table, research);
    const seen = correctedFrom(result);
    const nameSeen = seen === undefined ? undefined : capValues(table, { name: seen }).name;
    /** The list's row of a joined place, when it is new or says something else than the last time. */
    const rememberBeneath = (id) => {
      if (beneath === null) return;
      const values = capValues(table, beneath.values);
      if (beneathProv !== undefined && sameRecord(values, beneathProv.last_values)) return;
      plan.provenance.push({ source: beneath.source, source_id: beneath.sourceId, place_table: table, place_id: id, last_values: values });
      if (beneath.formerly !== undefined) plan.forgets.push(`${beneath.formerly.source}:${beneath.formerly.source_id}`);
    };
    const noteJoin = (id) => {
      if (beneath === null || (leadProv !== undefined && (beneathProv ?? beneath.formerly) !== undefined)) return;
      plan.listed.joined.push({ id, sourceId, newSourceId: beneath.sourceId, from: beneath.values.name, to: osm.name });
    };

    if (osmProv === undefined) {
      if (!goesIn(want)) {
        if (want.owner?.status === 'hidden') plan.listed.leftOut.push({ sourceId });
        else plan.listed[research?.status === 'hidden' ? 'skippedNo' : want.kind === 'other' ? 'waitingUnclear' : 'skippedWreck'].push(sourceId);
        continue;
      }
      const ownerNew = want.owner ? capValues(table, want.owner) : null;
      const id = want.id ?? newId();
      if (ownerNew?.location) {
        osmNew.country = lookUp.countryAt(ownerNew.location);
        if (table === 'dive_sites') osmNew.region_id = lookUp.regionAt(ownerNew.location, osmNew.country);
      }
      const values = capValues(table, withOwner(laid(table, osmNew, research), ownerNew));
      plan.inserts.push({ table, id, sourceId, values });
      if (table === 'dive_sites') reportRegion(id, sourceId, values.region_id, resNew?.region_id, osmNew.region_id);
      const at = { table, id, sourceId, source };
      const proposed = {};
      let osmFirst = osmNew;
      // Null where the result does not know OSM's name (`restated`): then there is nothing to measure from.
      if (nameSeen !== undefined && nameSeen !== null && differsFromAll(osmNew.name, [nameSeen, values.name])) {
        if (!disagree('osmUnderResearch', at, proposed, 'name', osmNew.name)) osmFirst = { ...osmNew, name: nameSeen };
      }
      fileFor(at, proposed);
      if (!sameValue(values.name, osmNew.name)) plan.listed.renamedByResearch.push({ id, sourceId, from: osmNew.name, to: values.name });
      plan.provenance.push({ source, source_id: sourceId, place_table: table, place_id: id, last_values: { ...osmFirst, ...memo } });
      rememberBeneath(id);
      if (resNew !== null && !isEmpty(Object.keys(resNew))) {
        const filedUnder = result?.key.startsWith('site:') ? id : sourceId;
        plan.provenance.push({ source: layerOf(table), source_id: layerKey(layerOf(table), filedUnder, id), place_table: table, place_id: id, last_values: resNew });
        if (table === 'dive_sites') plan.layers.push(layersFor(id, result, state, true, decidedBy(resNew, values, values)));
      }
      if (ownerNew !== null) {
        plan.provenance.push({ source: 'owner', source_id: layerKey('owner', `${source}:${sourceId}`, id), place_table: table, place_id: id, last_values: ownerNew });
      }
      noteJoin(id);
      plan.counts[table].inserted += 1;
      continue;
    }

    const id = osmProv.place_id;
    if (osmProv.place_table !== table) {
      plan.listed.kindChanged.push({ id, sourceId });
      continue;
    }
    const place = state.places.get(id);
    if (place === undefined) {
      plan.listed.missingPlace.push({ id, sourceId });
      continue;
    }
    // Somebody deleted it since, or merged it into another place: either way it is finished with, and
    // following its sources would only send every phone a changed copy of a row nobody sees. Left as it
    // is, sources and research layers alike, and listed; only the reset brings it back.
    if (place.deleted_at !== null && place.deleted_at !== undefined) {
      plan.listed.tombstoned.push({ id, sourceId });
      plan.counts[table].unchanged += 1;
      continue;
    }
    if (place.values.status === 'merged') {
      plan.listed.merged.push({ id, sourceId });
      plan.counts[table].unchanged += 1;
      continue;
    }

    const resProv = researchOf[table].get(id);
    const ownerProv = ownerOf.get(id);
    const ownerLast = ownerProv?.last_values ?? null;
    const ownerNew = want.owner === undefined ? ownerLast : want.owner === null ? null : capValues(table, want.owner);
    const osmLast = osmProv.last_values;
    const resLast = resProv?.last_values ?? null;
    // A result that is gone — deleted so the site is researched again — leaves research's last word in
    // effect until the new one arrives, rather than turning the place back into its OSM tags meanwhile.
    const resInEffect = resNew ?? resLast;
    const expected = capValues(table, withOwner(laid(table, osmLast, resLast), ownerLast));
    const target = capValues(table, withOwner(laid(table, osm, resInEffect), ownerNew));

    // The OSM name a corrected one is measured from; the last one where the result does not know it.
    const nameBefore = nameSeen === null ? osmLast.name : nameSeen;
    // A centre's sets are both sources' together, so OpenStreetMap changing its own contradicts nothing.
    const derived = [...OWN_MARKERS, ...(table === 'dive_centers' ? SET_FIELDS : builtFromOsm(result))];
    // Until #93 the overlay kept OSM's dive-links `unclear` under research's `no`, which gives no word,
    // so a place imported then holds OSM's mark where the rule now expects none. That is what the last
    // run wrote, not a correction: the place takes research's word, and nothing is listed. Only once:
    // OSM's last values from before #93 have no `source`, and this run teaches them it, so from then on
    // the same `unclear` is somebody's correction and kept like any other.
    const wroteOsmMark = (f, current) =>
      f === 'research' &&
      !('source' in osmLast) &&
      resLast !== null &&
      isEmpty(resLast.research) &&
      sameValue(current, osmLast.research);
    const final = {};
    const at = { table, id, sourceId, source };
    const proposed = {};
    // The disagreements not filed, whose last values are held: both sources' for a both-changed field,
    // OSM's for its change under research.
    const held = new Set();
    const heldOsm = new Set();
    // What a centre's own pages say against a person is for centre-review.mjs to tell, and no queue's: there only
    // a mapper's change is, and one under a value research filled in is filed below.
    const isMappers = (f) =>
      differsFromAll(osmNew[f], [osmLast[f], place.values[f]]) && !isWrittenAnew(f) && (SET_FIELDS.includes(f) || !researchWins(f, resInEffect));
    // Nor is it news when a mapper writes a centre's phone or website in another way, theirs or the one it has.
    const isWrittenAnew = (f) => table === 'dive_centers' && [osmLast[f], place.values[f]].some((value) => saysSame(f, osmNew[f], value, osmNew.country));
    // What a person took out of what research gave a centre is remembered as research's when it finds it no more:
    // forgotten, it would be back with the next pass that does.
    const heldFound = new Set();
    const isWithdrawn = (f) =>
      table === 'dive_centers' && resNew !== null && researchWins(f, resLast) && (SET_FIELDS.includes(f) ? resLast[f].some((one) => !(resNew[f] ?? []).includes(one)) : isEmpty(resNew[f]));
    for (const f of inOrder(table)) {
      // A moved place's country and region follow from where it is now. One that is where OSM has it
      // keeps OSM's answer, whatever its country was corrected to: it is still inside its region.
      const moved = f !== 'location' && final.location && !sameValue(final.location, osm.location);
      if (f === 'country' && moved) {
        osmNew.country = lookUp.countryAt(final.location);
        target.country = osmNew.country;
      }
      if (f === 'region_id' && moved) {
        const country = isCountryCode(final.country) ? final.country : osmNew.country;
        osmNew.region_id = lookUp.regionAt(final.location, country);
        if (!researchWins(f, resInEffect)) target.region_id = osmNew.region_id;
      }
      const current = place.values[f];
      final[f] = current;
      if (sameValue(current, expected[f]) || wroteOsmMark(f, current)) final[f] = target[f];
      else if (sameValue(target[f], current)) {
        // The sources say what the place already holds.
        if (isWithdrawn(f)) heldFound.add(f);
      } else if (sameValue(target[f], expected[f]) || (table === 'dive_centers' && isEmpty(ownerNew?.[f]) && !isMappers(f))) {
        plan.listed.keptCorrections.push({ id, sourceId, field: f });
      } else if (table === 'dive_centers' && SET_FIELDS.includes(f)) {
        if (!disagree('bothChanged', at, proposed, f, osmNew[f])) held.add(f);
      } else if (!disagree('bothChanged', at, proposed, f, target[f], !isEmpty(ownerNew?.[f]))) held.add(f);
      // What OSM said before: for a corrected name, the name research saw, and — once a run has applied
      // the correction (research's last values give it) — OSM's last name too, which a filing advanced.
      // A corrected name is under research even where this run files it as both changed: OSM's change
      // is then held, and the next run files it, as for any other field.
      const correctsName = f === 'name' && nameBefore !== undefined;
      const osmEarlier = correctsName
        ? [nameBefore, ...(sameValue(resLast?.name, resInEffect?.name) ? [osmLast.name] : [])]
        : [osmLast[f]];
      const underOwner = !isEmpty(ownerLast?.[f]) && !isEmpty(ownerNew?.[f]);
      const underResearch = correctsName || underOwner || (researchWins(f, resLast) && researchWins(f, resInEffect));
      // The first word of a source that just joined the place is no change of its mind.
      // A mapper who takes a centre's value out says nothing against the one it has from its own website.
      const isNews = table === 'dive_sites' || (!isEmpty(osmNew[f]) && !isWrittenAnew(f));
      if (leadProv !== undefined && !derived.includes(f) && underResearch && isNews && differsFromAll(osmNew[f], [...osmEarlier, target[f], final[f]])) {
        if (!disagree('osmUnderResearch', at, proposed, f, osmNew[f])) heldOsm.add(f);
      }
    }
    fileFor(at, proposed);

    if (table === 'dive_sites') reportRegion(id, sourceId, final.region_id, resInEffect?.region_id, osmNew.region_id);
    if (fieldsOf(table).some((f) => !sameValue(final[f], place.values[f]))) {
      plan.updates.push({ table, id, values: final, readAt: place.readAt });
      plan.counts[table].updated += 1;
      if (researchWins('name', resInEffect) && !sameValue(final.name, place.values.name) && sameValue(final.name, target.name)) {
        plan.listed.renamedByResearch.push({ id, sourceId, from: place.values.name, to: final.name });
      }
      if (final.status === 'hidden' && place.values.status !== 'hidden') plan.listed[table === 'dive_centers' ? 'leftOut' : 'hiddenByResearch'].push({ id, sourceId });
    } else {
      plan.counts[table].unchanged += 1;
    }

    // A corrected name held rather than filed is held at the name research saw, which it is measured from.
    const osmBefore = heldOsm.has('name') && nameBefore !== undefined ? { ...osmLast, name: nameBefore } : osmLast;
    const osmNext = { ...holding(osmNew, osmBefore, new Set([...held, ...heldOsm])), ...memo };
    if (leadProv === undefined || !sameRecord(osmNext, osmLast)) {
      plan.provenance.push({ source, source_id: sourceId, place_table: table, place_id: id, last_values: osmNext });
      if (formerly !== undefined) plan.forgets.push(`${formerly.source}:${formerly.source_id}`);
    }
    rememberBeneath(id);
    if (resNew !== null) {
      const resNext = holding(resNew, resLast, new Set([...held, ...heldFound]));
      if (resProv === undefined ? !isEmpty(Object.keys(resNext)) : !sameRecord(resNext, resLast)) {
        const filedUnder = resProv?.source_id ?? layerKey(layerOf(table), result?.key.startsWith('site:') ? id : sourceId, id);
        plan.provenance.push({ source: layerOf(table), source_id: filedUnder, place_table: table, place_id: id, last_values: resNext });
      }
    }
    // Emptied, not deleted, once the owner takes a word back: what they last said stays readable as `{}`.
    if (!sameRecord(ownerNew ?? {}, ownerLast ?? {})) {
      const saidOf = ownerProv?.source_id ?? layerKey('owner', `${source}:${sourceId}`, id);
      plan.provenance.push({ source: 'owner', source_id: saidOf, place_table: table, place_id: id, last_values: ownerNew ?? {} });
    }
    noteJoin(id);
    if (result !== null && result !== undefined) {
      load(id, result, decidedBy(resInEffect, target, final));
    } else if (ownerNew?.pin_from && state.details.has(id)) {
      // No pass to read this time, and the page of a pin just confirmed belongs to the sources there are.
      const stored = state.details.get(id);
      const { details } = withPage({ details: stored }, ownerNew.pin_from, true);
      if (details !== stored) plan.layers.push({ siteId: id, details, facts: null, notes: null });
    }
  }

  for (const { id, research, result } of own) {
    const place = state.places.get(id);
    const why = notTaken(place);
    if (why !== null) {
      plan.listed.diverSkipped.push({ id, why });
      continue;
    }
    if (result.verdict === 'no' && result.notice !== 'prohibited' && place.values.status !== 'hidden') plan.listed.diverNo.push({ id });
    if (!place.approved) {
      load(id, result, () => false);
      plan.counts.divers.inReview += 1;
      continue;
    }
    const found = capValues('dive_sites', research);
    const last = state.provenance.get(`research:${id}`)?.last_values ?? null;
    const { values, differs, said } = fillIn(place.values, found, last ?? {});
    if (correctName(result, place.values.name) !== null) plan.listed.diverDiffers.push({ id, field: 'name' });
    plan.listed.diverDiffers.push(...differs.map((field) => ({ id, field })));
    if (FOUND_FIELDS.some((f) => !sameValue(values[f], place.values[f]))) {
      plan.updates.push({ table: 'dive_sites', id, values, readAt: place.readAt });
      plan.counts.divers.filled += 1;
    } else {
      plan.counts.divers.unchanged += 1;
    }
    if (last === null || !sameRecord(said, last)) {
      plan.provenance.push({ source: 'research', source_id: id, place_table: 'dive_sites', place_id: id, last_values: said });
    }
    load(id, result, decidedBy(found, found, values));
  }

  const wanted = new Set(desired.filter((want) => !want.gone && (want.source ?? 'osm') === 'osm').map((want) => want.sourceId));
  for (const row of state.provenance.values()) {
    const key = `${row.source}:${row.source_id}`;
    if (plan.forgets.includes(key)) continue;
    if (row.source === 'osm' && !wanted.has(row.source_id)) {
      plan.listed.vanished.push({ id: row.place_id, sourceId: row.source_id });
    }
    // The list is ours, so a place that left it is somebody's edit there, not a source changing its mind.
    if (OTHER_SOURCES.includes(row.source) && !notes.onTheList.has(key)) {
      plan.listed.leftTheList.push({ id: row.place_id, sourceId: row.source_id });
    }
  }
  plan.listed.likelyRekeyed = rekeyPairs(plan, state);
  return plan;
};

const folded = (name) =>
  (name ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** How near a new place must be to a vanished one of the same name to be taken for it. */
export const REKEY_METRES = JOIN_METRES;

/**
 * A mapper who redraws a node as a way gives the place a new key: the run inserts it as new and lists
 * the old one as vanished. Pairs of the two — the same name, within 200 m, the same table — are listed
 * so the admin can merge them; the run itself never decides two places are one. The old place is known
 * by its other names too: where its name was corrected, OSM's is one of them, and the redrawn element
 * usually still has that. The same goes for where it is: the owner or the admin may have put the pin elsewhere.
 */
const rekeyPairs = (plan, state) => {
  const pairs = [];
  const osmRows = new Map(plan.provenance.filter((row) => row.source === 'osm').map((row) => [row.source_id, row.last_values]));
  for (const gone of plan.listed.vanished) {
    const old = state.places.get(gone.id);
    if (old === undefined) continue;
    const osmLast = state.provenance.get(`osm:${gone.sourceId}`)?.last_values;
    const oldPins = [old.values.location, osmLast?.location].filter((pin) => pin);
    const oldNames = [old.values.name, osmLast?.name, ...(old.values.alt_names ?? [])].map(folded);
    for (const added of plan.inserts) {
      if (added.table !== old.table) continue;
      const osmNew = osmRows.get(added.sourceId);
      const newPins = [added.values.location, osmNew?.location].filter((pin) => pin);
      const newNames = [added.values.name, osmNew?.name].map(folded);
      if (!newNames.some((name) => name !== '' && oldNames.includes(name))) continue;
      if (!newPins.some((pin) => oldPins.some((oldPin) => metres(pin, oldPin) <= REKEY_METRES))) continue;
      pairs.push({ id: gone.id, sourceId: gone.sourceId, newSourceId: added.sourceId });
    }
  }
  return pairs;
};
