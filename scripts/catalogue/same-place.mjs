// When two sources mean one place (#236). A site from another source is held against OpenStreetMap's by name
// and distance before it goes into the catalogue, or a wreck both know would have two pins. The run decides
// alone only where nothing else could be meant, and asks the owner about the rest; an answer is kept for good
// (answers.mjs). Names are compared as the research tool compares them (scripts/research/names.mjs).
import { folded, namesMatch } from '../research/names.mjs';

/** Within this a place of the same name is the same place. */
export const JOIN_METRES = 200;
/** Within this it may be, so the owner is asked. */
export const ASK_METRES = 5000;

const METRES_PER_DEGREE = 111_000;

/** Metres between two points (haversine). */
export const metres = (a, b) => {
  const rad = (deg) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
};

/** `key → the pairs that have it`, by one end of a pair. */
const byEnd = (pairs, end) => {
  const out = new Map();
  for (const pair of pairs) out.set(pair[end], [...(out.get(pair[end]) ?? []), pair]);
  return out;
};

/**
 * Which of `others` (places of other sources) are places OpenStreetMap has.
 * Both lists hold `{ key, names, location }`, the key `site:<our id>` or `osm:<element>`, every name a place
 * goes by, and the pin it would have. `answers` are the owner's (`readAnswers`).
 *   joined  our key → `{ key, pin }`: one place, with whose pin is right when the owner said (`ours` · `osm`)
 *   asks    `{ id, key, metres, because }`: near (one name, not next door), alike (only much of the name),
 *           shared (a name many places have), several (more than one could be it)
 * `spokenFor` are the elements that are one of our places since an earlier run: nothing is joined to one.
 */
export const matchPlaces = (others, osmPlaces, { samePlace }, spokenFor = new Set()) => {
  const remembered = new Map();
  const fold = (name) => {
    if (!remembered.has(name)) remembered.set(name, folded(name));
    return remembered.get(name);
  };
  const idOf = (key) => key.slice('site:'.length);
  const answerTo = (ours, theirs) => samePlace.get(`${idOf(ours)} ${theirs}`);

  const sure = [];
  const pairs = [];
  // By the owner's yes the element is ours, so it goes by our names as well: another of ours is asked about it
  // by those, in this run as in every later one.
  const byYes = new Map();
  for (const { key, names } of others) {
    for (const place of osmPlaces) if (answerTo(key, place.key)?.answer === 'yes') byYes.set(place.key, [...(byYes.get(place.key) ?? []), ...names]);
  }
  for (const other of others) {
    for (const place of osmPlaces) {
      const answer = answerTo(other.key, place.key);
      if (answer?.answer === 'no') continue;
      const pair = { ours: other.key, theirs: place.key };
      if (answer?.answer === 'yes') {
        sure.push({ ...pair, pin: answer.pin, metres: metres(other.location, place.location) });
        continue;
      }
      if (Math.abs(place.location.latitude - other.location.latitude) * METRES_PER_DEGREE > ASK_METRES) continue;
      const distance = metres(other.location, place.location);
      if (distance > ASK_METRES) continue;
      const name = namesMatch(other.names, [...place.names, ...(byYes.get(place.key) ?? [])], fold);
      if (name !== null) pairs.push({ ...pair, metres: distance, name, nextDoor: name === 'same' && distance <= JOIN_METRES });
    }
  }

  // The owner's word first: what it joins is spoken for, and nothing else is asked about our end of it.
  const taken = { ours: new Set(sure.map(({ ours }) => ours)), theirs: new Set([...spokenFor, ...sure.map(({ theirs }) => theirs)]) };
  const joined = new Map();
  const asks = [];
  const ask = (pair, because) => asks.push({ id: idOf(pair.ours), key: pair.theirs, metres: pair.metres, because });
  const yeses = { ours: byEnd(sure, 'ours'), theirs: byEnd(sure, 'theirs') };
  for (const pair of sure) {
    // Two yeses about one end cannot both be right, and which is the slip nobody but the owner knows.
    if (spokenFor.has(pair.theirs) || yeses.ours.get(pair.ours).length > 1 || yeses.theirs.get(pair.theirs).length > 1) ask(pair, 'several');
    else joined.set(pair.ours, { key: pair.theirs, pin: pair.pin });
  }
  const open = pairs.filter(({ ours }) => !taken.ours.has(ours));
  const nextDoor = open.filter((pair) => pair.nextDoor);
  const forTheirs = byEnd(nextDoor, 'theirs');
  for (const [ours, candidates] of byEnd(open, 'ours')) {
    const near = candidates.filter((pair) => pair.nextDoor);
    if (near.length === 0) for (const pair of candidates) ask(pair, pair.name === 'same' ? 'near' : pair.name);
    else if (near.length > 1 || taken.theirs.has(near[0].theirs) || forTheirs.get(near[0].theirs).length > 1) for (const pair of near) ask(pair, 'several');
    else joined.set(ours, { key: near[0].theirs, pin: null });
  }

  return { joined, asks };
};
