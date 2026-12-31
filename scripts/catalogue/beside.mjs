// The places of the list of other sources (others.mjs) put beside OpenStreetMap's (#236): which are one
// place, which the owner has to be asked about, and whose word on such a place counts.
//
// NOTHING HERE IS GUESSED FROM WHAT A RUN HAPPENS TO SEE. Lines are corrected and taken away, elements are
// renamed, redrawn and deleted, passes are taken out to be made again, and each of those must leave the place
// as it is. So the list's row of a place (`catalogue_provenance`) remembers two things beside its values:
//   our_id      which line it is of, so a line is known whatever its source, its name or the place's id is
//   read_until  the newest pass of research any run has weighed for it, so only a newer one is news
// and the owner's row remembers `pin_from`, the page a confirmed pin is from, for as long as the pin stands.
//
// A catalogue place whose element OpenStreetMap no longer has is still there to be asked about and joined:
// `buildDesired`'s list is given with those too (`gone`), and those nothing was said of are taken out again.
import { NOT_A_SOURCE } from './fields.mjs';
import { OTHER_SOURCES, withPage } from './others.mjs';
import { goesIn } from './plan.mjs';
import { matchPlaces } from './same-place.mjs';
import { spelling } from '../research/text.mjs';
import { betterResult, restated } from './values.mjs';

/** Whether a place is finished with: deleted, or merged into another. */
export const isOver = (place) => (place?.deleted_at ?? null) !== null || place?.values.status === 'merged';

const time = (at) => (at === undefined || at === null ? null : new Date(at).getTime());
const newest = (results) => results.reduce((a, b) => (time(b.researched_at) > time(a.researched_at) ? b : a));

/**
 * Which of a place's two results counts, either null. `stored` is when the pass the catalogue holds was made
 * and `readUntil` the newest pass a run has weighed for the place.
 *   a run that joins the two   a verified one before any other, then the newer
 *   later                      a pass newer than every one weighed so far, whatever it says; else the one held
 * Null when the pass held is in neither: it was taken out to be made again, or left with its line, and its
 * last word stands until a newer one comes.
 */
export const resultOf = (theirs, ours, { isJoin, stored, readUntil }) => {
  const results = [theirs, ours].filter((result) => result !== null);
  if (results.length === 0) return null;
  const held = time(stored);
  if (held === null) return betterResult(theirs, ours);
  if (!isJoin) {
    const fresh = results.filter((result) => time(result.researched_at) > (time(readUntil) ?? held));
    if (fresh.length > 0) return newest(fresh);
  }
  const itself = results.find((result) => time(result.researched_at) === held) ?? null;
  if (!isJoin || itself === null) return itself;
  return betterResult(theirs, ours);
};

/**
 * @param desired OpenStreetMap's places as `buildDesired` makes them, and the catalogue's whose element is gone
 * @param others the list's, the same way (`id` ours, `source`, `sourceId`, `from` the line)
 * @param valuesOf (result, want) → research's values of that place
 * Returns the two as one list for `planImport`, `listed` what it is to list, and `onTheList`.
 */
export const besideOsm = ({ desired, others, answers, state, valuesOf }) => {
  const listed = { waitingSamePlace: [], samePlaceTwice: [], banAside: [], idTaken: [], answersUnused: [] };
  const rows = [...state.provenance.values()];
  const byPlace = (source) => new Map(rows.filter((row) => row.source === source).map((row) => [row.place_id, row]));
  const [osmRowOf, researchOf, ownerOf] = ['osm', 'research', 'owner'].map(byPlace);
  const lineRows = rows.filter(({ source }) => OTHER_SOURCES.includes(source));
  const lineOf = new Map(lineRows.map((row) => [row.last_values.our_id, row]));
  const mergedInto = new Map();
  for (const [id, { merged_into: into }] of state.places) if (into) mergedInto.set(into, [...(mergedInto.get(into) ?? []), id]);

  const osmRow = (sourceId) => state.provenance.get(`osm:${sourceId}`);
  const elementOf = (placeId) => osmRowOf.get(placeId)?.source_id;
  const storedAt = (placeId) => state.details.get(placeId)?.researched_at;

  const out = [...desired];
  const at = new Map(desired.map((want, i) => [want.sourceId, i]).filter(([, i]) => desired[i].table === 'dive_sites'));
  const wantOf = (sourceId) => out[at.get(sourceId)];
  const change = (sourceId, parts) => (out[at.get(sourceId)] = { ...wantOf(sourceId), ...parts });

  const answerTo = (other, sourceId) => answers.samePlace.get(`${other.id} osm:${sourceId}`);
  /** The owner's word on the pin of our line and the element: a pin, none any more (null), or nothing said. */
  const pinBy = (other, sourceId) => {
    const answer = answerTo(other, sourceId);
    if (answer?.answer !== 'yes') return undefined;
    const { page, read_at } = other.from;
    return answer.pin === 'ours' ? { location: other.osm.location, pin_from: { page, read_at } } : null;
  };
  /** A result whose name is not the source's: research read the place by the name it goes by here. */
  const read = (result, want, placeId) => {
    const res = restated(result, researchOf.get(placeId)?.last_values.name);
    return { result: res, research: valuesOf(res, want) };
  };
  const unused = (other, sourceId, why) => listed.answersUnused.push({ id: other.id, sourceId, why: `same_place: ${answerTo(other, sourceId).answer}${why}` });

  /** The elements the owner said our line is. */
  const yesesOf = (other) => [...answers.samePlace.values()].filter(({ id, answer }) => id === other.id && answer === 'yes').map(({ key }) => key.slice('osm:'.length));

  // Every name a place goes by, with its sources and by a person's word here, so what was next door once is not a
  // stranger later. Not a name the catalogue holds only because a source gave it before: this run may take
  // it away, and the next would answer otherwise.
  const names = new Map();
  const nameBy = (key, ...more) => names.set(key, [...new Set([...(names.get(key) ?? []), ...more.flat(Infinity)].filter((name) => typeof name === 'string' && name.trim() !== ''))]);
  const namesFrom = (want, placeId) => {
    const place = state.places.get(placeId)?.values;
    const sources = rows.filter((row) => row.place_id === placeId && row.source !== 'owner');
    const said = new Set(sources.flatMap(({ last_values: last }) => [last.name, ...(last.alt_names ?? [])]));
    const persons = [place?.name, ...(place?.alt_names ?? [])].filter((name) => !said.has(name));
    // With no pass to read, what research last said of the place still stands.
    const last = want.result === null ? researchOf.get(placeId)?.last_values : undefined;
    return [want.osm.name, want.ownName, want.osm.alt_names, last?.name, last?.alt_names, want.result?.osm.name, want.result?.compact.name, want.result?.compact.alt_names, want.research?.name, persons];
  };
  for (const [sourceId, i] of at) nameBy(`osm:${sourceId}`, namesFrom(desired[i], osmRow(sourceId)?.place_id));

  /** Our line and the element are one place: it follows the element, and research and pins are weighed for both. */
  const joined = new Set();
  const join = (other, sourceId, pin = pinBy(other, sourceId)) => {
    const want = wantOf(sourceId);
    const placeId = (osmRow(sourceId) ?? want.formerly)?.place_id ?? other.placeId;
    const isJoin = other.row === undefined || (osmRow(sourceId) === undefined && want.formerly === undefined);
    const readUntil = other.row?.last_values.read_until;
    const result = resultOf(want.result, other.result, { isJoin, stored: storedAt(placeId), readUntil });
    const aside = result === want.result ? other.result : want.result;
    if (aside?.notice === 'prohibited' && result?.notice !== 'prohibited') listed.banAside.push({ id: placeId ?? other.id, sourceId, newSourceId: other.sourceId });
    const weighed = [want.result, other.result].filter((one) => one !== null).map((one) => time(one.researched_at));
    const until = Math.max(...weighed, time(readUntil) ?? -Infinity);
    const values = { ...other.osm, our_id: other.id, ...(until === -Infinity ? {} : { read_until: new Date(until).toISOString() }) };
    change(sourceId, {
      ...(result === null ? { result: null, research: null } : result === want.result ? {} : read(other.result, want, placeId)),
      id: other.id,
      beneath: { source: other.source, sourceId: other.sourceId, values, formerly: other.formerly },
      ...(pin === undefined ? {} : { owner: pin }),
    });
    joined.add(sourceId);
    nameBy(`osm:${sourceId}`, names.get(`site:${other.id}`));
  };

  // ---- the lines, by what the catalogue knows of each ----
  const open = [];
  const rest = [];
  const mergedLines = [];
  const spokenFor = new Set();
  for (const want of others) {
    const row = lineOf.get(want.id);
    const byKey = state.provenance.get(`${want.source}:${want.sourceId}`);
    // Somebody else's place under our id, or our source's id on another line's row: nothing to go by.
    if ((row === undefined && state.places.has(want.id)) || (byKey !== undefined && byKey !== row)) {
      listed.idTaken.push({ id: want.id, sourceId: want.sourceId });
      continue;
    }
    const placeId = row?.place_id;
    const other = { ...want, placeId, row, formerly: byKey === undefined ? row : undefined, memo: { our_id: want.id } };
    if (other.result !== null && spelling(other.result.osm.name ?? '') !== spelling(other.osm.name)) Object.assign(other, read(other.result, other, placeId));
    // Being researched again: it is still the wreck its last pass called it.
    if (other.result === null && row !== undefined) other.osm = { ...other.osm, wreck_name: row.last_values.wreck_name ?? null };
    nameBy(`site:${other.id}`, namesFrom(other, placeId));

    const place = state.places.get(placeId);
    if (placeId !== undefined && isOver(place)) {
      rest.push(other);
      if (place.merged_into) mergedLines.push([other, elementOf(place.merged_into)]);
      else for (const sourceId of yesesOf(other)) unused(other, sourceId, ', but our place was deleted');
      continue;
    }
    const element = elementOf(placeId);
    if (element === undefined || !at.has(element)) {
      open.push(other);
      continue;
    }
    // One place since an earlier run, whatever the two are called now. The owner may since have said that
    // another element is the place: it is, when the first is gone and the new one is no place of its own yet.
    let current = element;
    if (answerTo(other, element)?.answer === 'no') unused(other, element, `, but it is one with ${element} since an earlier run`);
    for (const said of yesesOf(other)) {
      if (said !== element && at.has(said)) {
        if (current === element && wantOf(element).gone && osmRow(said) === undefined) current = said;
        else if (wantOf(element).gone && osmRow(said)?.place_id !== placeId && !isOver(state.places.get(osmRow(said)?.place_id))) {
          listed.samePlaceTwice.push({ id: placeId, sourceId: other.sourceId, newSourceId: said });
        } else unused(other, said, `, but it is one with ${element} since an earlier run`);
      }
    }
    if (current !== element) {
      change(current, { formerly: osmRow(element) });
      out[at.get(element)] = null;
      at.delete(element);
    }
    spokenFor.add(`osm:${current}`);
    join(other, current);
  }

  // A line the admin merged into the place of an element: the owner's pin goes along, but not over a word on
  // the line that place is joined to.
  for (const [other, survivor] of mergedLines) {
    for (const sourceId of yesesOf(other)) if (sourceId !== survivor) unused(other, sourceId, ', but our place was merged into another');
    const pin = at.has(survivor) ? pinBy(other, survivor) : undefined;
    const isTaken = joined.has(survivor) && wantOf(survivor).beneath.values.our_id !== other.id;
    if (pin !== undefined && !isTaken) change(survivor, { owner: pin });
  }
  for (const other of open) {
    // …and the other way round: the element's place was merged into ours.
    for (const merged of mergedInto.get(other.placeId) ?? []) {
      const from = elementOf(merged);
      const answer = from === undefined ? undefined : answerTo(other, from);
      if (answer?.answer !== 'yes') continue;
      const location = at.has(from) ? wantOf(from).osm.location : osmRow(from).last_values.location;
      const pinFrom = { page: `https://www.openstreetmap.org/${from}`, read_at: answer.at?.slice(0, 10) ?? other.from.read_at };
      other.owner = answer.pin === 'osm' ? { location, pin_from: pinFrom } : null;
    }
  }

  // ---- the lines no run has joined, held against every site there is ----
  const waiting = new Set();
  const byKey = new Map(open.map((other) => [`site:${other.id}`, other]));
  for (const other of open) {
    // A yes about an element whose place was merged away means the place it went into.
    for (const said of yesesOf(other)) {
      const theirs = state.places.get(osmRow(said)?.place_id);
      if (!isOver(theirs) || !byKey.has(`site:${other.id}`)) continue;
      const element = elementOf(theirs.merged_into);
      if (!theirs.merged_into) unused(other, said, ', but its place was deleted');
      else if (other.placeId !== undefined) continue;
      else if (element !== undefined && at.has(element) && !joined.has(element)) {
        join(other, element, pinBy(other, said));
        byKey.delete(`site:${other.id}`);
      } else {
        unused(other, said, ', but its place was merged into another');
        waiting.add(other);
      }
    }
  }
  // A place retagged from a centre stays the centre it is here, and one that is over is nobody's twin.
  const candidates = [...at.keys()].filter((sourceId) => {
    const row = osmRow(sourceId);
    return row === undefined || (row.place_table === 'dive_sites' && !isOver(state.places.get(row.place_id)));
  });
  // Two places of the catalogue are the admin's to merge, never a run's.
  const joinedTo = new Map();
  const settle = (other, sourceId) => {
    byKey.delete(`site:${other.id}`);
    if (other.placeId !== undefined && osmRow(sourceId) !== undefined) {
      listed.samePlaceTwice.push({ id: other.placeId, sourceId: other.sourceId, newSourceId: sourceId });
      rest.push(other);
    } else {
      join(other, sourceId);
      joinedTo.set(sourceId, other);
    }
  };
  // The owner's yes before anything is compared, since with it go our names and maybe our pin. Two of them
  // that cannot both be right are left to be asked about again.
  const said = [...byKey.values()].map((other) => [other, yesesOf(other).filter((sourceId) => candidates.includes(sourceId))]);
  for (const [other, [sourceId, ...more]] of said) {
    if (sourceId === undefined || more.length > 0 || joined.has(sourceId)) continue;
    if (said.every(([another, theirs]) => another === other || !theirs.includes(sourceId))) settle(other, sourceId);
  }

  // The pin a place will have: the owner's, else where its source has it, and without a source where it is.
  const pinOf = (sourceId) => {
    const want = wantOf(sourceId);
    const placeId = osmRow(sourceId)?.place_id;
    const confirmed = want.owner === undefined ? ownerOf.get(placeId)?.last_values.location : want.owner?.location;
    return confirmed ?? (want.gone ? state.places.get(placeId).values.location : null) ?? want.osm.location;
  };
  const found = matchPlaces(
    [...byKey].map(([key, other]) => ({ key, names: names.get(key), location: other.osm.location })),
    candidates.map((sourceId) => ({ key: `osm:${sourceId}`, names: names.get(`osm:${sourceId}`), location: pinOf(sourceId) })),
    answers,
    new Set([...spokenFor, ...[...joined].map((sourceId) => `osm:${sourceId}`)]),
  );

  for (const [key, { key: osmKey }] of found.joined) settle(byKey.get(key), osmKey.slice('osm:'.length));

  const ask = (other, sourceId, why) =>
    listed.waitingSamePlace.push({ id: other.id, sourceId: other.sourceId, newSourceId: sourceId, from: other.osm.name, to: wantOf(sourceId).osm.name, why });
  for (const { id, key, metres, because } of found.asks) {
    const other = byKey.get(`site:${id}`);
    const sourceId = key.slice('osm:'.length);
    ask(other, sourceId, `${because}, ${Math.round(metres)} m`);
    // The one the catalogue does not hold yet waits; when it holds neither, OpenStreetMap's goes in, if it does.
    const isHeld = osmRow(sourceId) !== undefined || wantOf(sourceId).formerly !== undefined || joinedTo.get(sourceId)?.placeId !== undefined;
    if (other.placeId === undefined) {
      if (isHeld || goesIn(wantOf(sourceId))) waiting.add(other);
    } else if (!isHeld) waiting.add(wantOf(sourceId));
  }
  for (const [sourceId, other] of joinedTo) if (waiting.has(wantOf(sourceId))) ask(other, sourceId, 'one with it, and it waits');

  const ourIds = new Set(others.map(({ id }) => id));
  for (const { id, key, answer } of answers.samePlace.values()) {
    const sourceId = key.slice('osm:'.length);
    const isKnown = at.has(sourceId) || osmRow(sourceId) !== undefined;
    if (!ourIds.has(id) || !isKnown) listed.answersUnused.push({ id, sourceId, why: `same_place: ${answer}` });
  }

  // A joined place whose line is gone: the element's own result is news only when it is newer than all weighed.
  const lineAt = new Map(lineRows.map((row) => [row.place_id, row]));
  for (const sourceId of at.keys()) {
    const row = lineAt.get(osmRow(sourceId)?.place_id);
    const want = wantOf(sourceId);
    if (row === undefined || joined.has(sourceId) || want.result === null) continue;
    const result = resultOf(want.result, null, { isJoin: false, stored: storedAt(row.place_id), readUntil: row.last_values.read_until });
    if (result === null) change(sourceId, { result: null, research: null });
  }

  const wants = [...out.filter((want) => want !== null), ...rest, ...byKey.values()]
    .filter((want) => !waiting.has(want))
    .filter((want) => !want.gone || want.result !== null || want.beneath !== undefined || want.owner !== undefined);
  return {
    // The page a confirmed pin is from is among the place's sources, whoever the place is credited to.
    desired: wants.map((want) => {
      const placeId = want.placeId ?? (want.source === undefined ? (osmRow(want.sourceId) ?? want.formerly)?.place_id : undefined);
      const { pin_from: page } = (want.owner === undefined ? ownerOf.get(placeId)?.last_values : want.owner) ?? {};
      return page === undefined || want.result === null ? want : { ...want, result: withPage(want.result, page, true) };
    }),
    listed,
    onTheList: new Set(others.map(({ source, sourceId }) => `${source}:${sourceId}`)),
  };
};

/** Every place a source names, and every line one was made of: research of those is no diver's (#148). */
export const fromSources = (state) => {
  const rows = [...state.provenance.values()].filter(({ source }) => !NOT_A_SOURCE.includes(source));
  return new Set(rows.flatMap((row) => [row.place_id, row.last_values.our_id]));
};
