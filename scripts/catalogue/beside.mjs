// The places of the list of other sources (others.mjs) put beside OpenStreetMap's (#236): which are one
// place, which the owner has to be asked about, and whose word on such a place counts. It needs what the
// catalogue holds, because a place both sources have is known by its provenance rows once a run has joined
// it, whatever the two are called by then, and because of two that may be one the new one waits.
//
// A place is recognised by OUR ID first and by its source's id second, so a line whose source somebody put
// right stays the same place (its old row is forgotten), and never by its name alone.
import { NOT_A_SOURCE } from './fields.mjs';
import { withPage } from './others.mjs';
import { goesIn } from './plan.mjs';
import { matchPlaces } from './same-place.mjs';
import { spelling } from '../research/text.mjs';
import { betterResult, restated } from './values.mjs';

/** Whether a place is finished with: deleted, or merged into another. */
const isOver = (place) => (place?.deleted_at ?? null) !== null || place?.values.status === 'merged';

const newest = (results) => results.reduce((a, b) => (new Date(b.researched_at) > new Date(a.researched_at) ? b : a));
const isAfter = (result, time) => time !== undefined && time !== null && new Date(result.researched_at) > new Date(time);

/**
 * Which of a joined place's two results counts, either null: a pass made since the two were joined, as it is
 * of the one place they are, the newest of those; else a verified one before any other, and then the newer.
 * Null when the pass the catalogue holds is gone from the folder and nothing newer is there: it was taken
 * out to be made again, and its last word stands meanwhile.
 */
export const resultOf = (theirs, ours, { joinedAt, stored }) => {
  const results = [theirs, ours].filter((result) => result !== null);
  if (results.length === 0) return null;
  const since = results.filter((result) => isAfter(result, joinedAt));
  if (since.length > 0) return newest(since);
  const isStored = (result) => new Date(result.researched_at).getTime() === new Date(stored).getTime();
  if (stored !== undefined && stored !== null && !results.some((result) => isStored(result) || isAfter(result, stored))) return null;
  return betterResult(theirs, ours);
};

/**
 * @param desired OpenStreetMap's places, as `buildDesired` makes them
 * @param others the list's, the same way (`id` ours, `source`, `sourceId`)
 * @param valuesOf (result, want) → research's values of that place
 * Returns the two as one list for `planImport`, `listed` what it is to list, and `onTheList`.
 */
export const besideOsm = ({ desired, others, answers, state, valuesOf }) => {
  const listed = { waitingSamePlace: [], samePlaceTwice: [], banAside: [], idTaken: [], answersUnused: [] };
  const rowsOf = new Map();
  const mergedInto = new Map();
  for (const row of state.provenance.values()) {
    if (!NOT_A_SOURCE.includes(row.source)) rowsOf.set(row.place_id, [...(rowsOf.get(row.place_id) ?? []), row]);
  }
  for (const [id, { merged_into: into }] of state.places) if (into) mergedInto.set(into, [...(mergedInto.get(into) ?? []), id]);
  const researched = new Map([...state.provenance.values()].filter(({ source }) => source === 'research').map((row) => [row.place_id, row]));
  const elementOf = (placeId) => rowsOf.get(placeId)?.find(({ source }) => source === 'osm')?.source_id;
  const osmRow = (sourceId) => state.provenance.get(`osm:${sourceId}`);

  const out = [...desired];
  const at = new Map(desired.map((want, i) => [want.sourceId, i]).filter(([, i]) => desired[i].table === 'dive_sites'));
  const answerTo = (other, sourceId) => answers.samePlace.get(`${other.id} osm:${sourceId}`);
  /** The owner's word on the pin of `other` and the element: theirs, none any more (null), or nothing said. */
  const ownerOf = (other, sourceId) => {
    const answer = answerTo(other, sourceId);
    if (answer?.answer !== 'yes') return undefined;
    return answer.pin === 'ours' ? { location: other.osm.location } : null;
  };
  /** A result whose name is not the list's: research read the place by the name it goes by here. */
  const read = (result, want, placeId) => {
    const res = restated(result, researched.get(placeId)?.last_values.name);
    return { result: res, research: valuesOf(res, want) };
  };

  // Every name a place goes by, with its sources and by a person's word here, so what was next door once is not a
  // stranger later. Not a name the catalogue holds only because a source gave it before: this run may take
  // it away, and the next would answer otherwise.
  const names = new Map();
  const nameBy = (key, ...more) => names.set(key, [...new Set([...(names.get(key) ?? []), ...more.flat(Infinity)].filter((name) => typeof name === 'string' && name.trim() !== ''))]);
  const namesFrom = (want, placeId) => {
    const place = state.places.get(placeId)?.values;
    const said = new Set([...(rowsOf.get(placeId) ?? []), researched.get(placeId)].flatMap((row) => [row?.last_values.name, ...(row?.last_values.alt_names ?? [])]));
    const persons = [place?.name, ...(place?.alt_names ?? [])].filter((name) => !said.has(name));
    return [want.osm.name, want.ownName, want.osm.alt_names, want.result?.osm.name, want.result?.compact.name, want.result?.compact.alt_names, want.research?.name, persons];
  };
  for (const [sourceId, i] of at) nameBy(`osm:${sourceId}`, namesFrom(desired[i], osmRow(sourceId)?.place_id));
  for (const other of others) nameBy(`site:${other.id}`, namesFrom(other, other.id));

  const join = (other, sourceId) => {
    const want = out[at.get(sourceId)];
    const [lead, beneath] = [osmRow(sourceId), other.row ?? other.formerly];
    const placeId = lead?.place_id ?? other.placeId;
    const joinedAt = lead && beneath ? newest([lead, beneath].map((row) => ({ researched_at: row.created_at }))).researched_at : undefined;
    const result = resultOf(want.result, other.result, { joinedAt, stored: state.details.get(placeId)?.researched_at });
    const aside = result === want.result ? other.result : want.result;
    if (aside?.notice === 'prohibited' && result?.notice !== 'prohibited') listed.banAside.push({ id: placeId ?? other.id, sourceId, newSourceId: other.sourceId });
    const owner = ownerOf(other, sourceId);
    const counted = result === null ? { result: null, research: null } : result === want.result ? {} : read(other.result, want, placeId);
    const joined = { ...want, ...counted, id: other.id, beneath: { source: other.source, sourceId: other.sourceId, values: other.osm, formerly: other.formerly }, owner };
    // The page our pin is from is then the place's source for it, whichever source the place is credited to.
    out[at.get(sourceId)] = owner && joined.result !== null ? { ...joined, result: withPage(joined.result, other.from, true) } : joined;
    nameBy(`osm:${sourceId}`, names.get(`site:${other.id}`));
  };

  const open = [];
  const rest = [];
  const spokenFor = new Set();
  for (const want of others) {
    const row = state.provenance.get(`${want.source}:${want.sourceId}`);
    const placeId = rowsOf.has(want.id) ? want.id : row?.place_id;
    // Somebody else's place under our id, or our source's id under another place's row: nothing to go by.
    if ((placeId === undefined && state.places.has(want.id)) || (row !== undefined && row.place_id !== placeId)) {
      listed.idTaken.push({ id: want.id, sourceId: want.sourceId });
      continue;
    }
    const formerly = row === undefined && placeId !== undefined ? rowsOf.get(placeId).find(({ source }) => source !== 'osm') : undefined;
    const other = { ...want, placeId, row, formerly };
    if (other.result !== null && spelling(other.result.osm.name ?? '') !== spelling(other.osm.name)) Object.assign(other, read(other.result, other, placeId));
    // Being researched again: it is still the wreck its last pass called it.
    if (other.result === null && placeId !== undefined) other.osm = { ...other.osm, wreck_name: (row ?? formerly)?.last_values.wreck_name ?? null };

    const place = state.places.get(placeId);
    const element = elementOf(placeId);
    if (placeId !== undefined && isOver(place)) {
      rest.push(other);
      // Merged by the admin into the place of the element it was one with: the owner's pin goes along.
      const survivor = elementOf(place.merged_into);
      if (at.has(survivor)) out[at.get(survivor)] = { ...out[at.get(survivor)], owner: ownerOf(other, survivor) };
    } else if (element !== undefined) {
      // One place since an earlier run. Without its element it is left as it is, like any place
      // OpenStreetMap lost: the plan lists it.
      spokenFor.add(`osm:${element}`);
      if (at.has(element)) join(other, element);
      const answer = answerTo(other, element);
      if (answer?.answer === 'no') listed.answersUnused.push({ id: other.id, sourceId: element, why: 'same_place: no, but the two are one place since an earlier run' });
    } else {
      // …and the other way round: the element's place was merged into ours.
      for (const merged of mergedInto.get(placeId) ?? []) {
        const from = elementOf(merged);
        const answer = from === undefined ? undefined : answerTo(other, from);
        if (answer?.answer === 'yes' && at.has(from)) other.owner = answer.pin === 'osm' ? { location: out[at.get(from)].osm.location } : null;
      }
      open.push(other);
    }
  }

  // A place retagged from a centre stays the centre it is here, and one that is over is nobody's twin.
  const candidates = [...at.keys()].filter((sourceId) => {
    const row = osmRow(sourceId);
    return row === undefined || (row.place_table === 'dive_sites' && !isOver(state.places.get(row.place_id)));
  });
  const asPlace = (key, want) => ({ key, names: names.get(key), location: want.osm.location });
  const found = matchPlaces(
    open.map((other) => asPlace(`site:${other.id}`, other)),
    candidates.map((sourceId) => asPlace(`osm:${sourceId}`, out[at.get(sourceId)])),
    answers,
    spokenFor,
  );

  const byKey = new Map(open.map((other) => [`site:${other.id}`, other]));
  const joinedTo = new Map();
  for (const [key, { key: osmKey }] of found.joined) {
    const other = byKey.get(key);
    const sourceId = osmKey.slice('osm:'.length);
    // Two places of the catalogue are the admin's to merge, never a run's.
    if (other.placeId !== undefined && osmRow(sourceId) !== undefined) {
      listed.samePlaceTwice.push({ id: other.placeId, sourceId: other.sourceId, newSourceId: sourceId });
      rest.push(other);
    } else {
      join(other, sourceId);
      joinedTo.set(sourceId, other);
    }
    byKey.delete(key);
  }

  const waiting = new Set();
  const ask = (other, sourceId, why) =>
    listed.waitingSamePlace.push({ id: other.id, sourceId: other.sourceId, newSourceId: sourceId, from: other.osm.name, to: out[at.get(sourceId)].osm.name, why });
  for (const { id, key, metres, because } of found.asks) {
    const other = byKey.get(`site:${id}`);
    const sourceId = key.slice('osm:'.length);
    const want = out[at.get(sourceId)];
    ask(other, sourceId, `${because}, ${Math.round(metres)} m`);
    // The one the catalogue does not hold yet waits; when it holds neither, OpenStreetMap's goes in, if it does.
    const isHeld = osmRow(sourceId) !== undefined || joinedTo.get(sourceId)?.placeId !== undefined;
    if (other.placeId === undefined) {
      if (isHeld || goesIn(want)) waiting.add(other);
    } else if (!isHeld) waiting.add(want);
  }
  for (const [sourceId, other] of joinedTo) if (waiting.has(out[at.get(sourceId)])) ask(other, sourceId, 'one with it, and it waits');

  const ourIds = new Set(others.map(({ id }) => id));
  for (const { id, key, answer } of answers.samePlace.values()) {
    const sourceId = key.slice('osm:'.length);
    if (!ourIds.has(id) || !at.has(sourceId)) listed.answersUnused.push({ id, sourceId, why: `same_place: ${answer}` });
  }
  return {
    desired: [...out, ...rest, ...byKey.values()].filter((want) => !waiting.has(want)),
    listed,
    onTheList: new Set(others.map(({ source, sourceId }) => `${source}:${sourceId}`)),
  };
};
