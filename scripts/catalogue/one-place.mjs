// Two of OpenStreetMap's sites the owner says are one (#236, `one_place` in answers.mjs): the point and the outline
// of a reef, a wreck and the buoys above it. Nothing but a person can tell. (A line of the list of other sources and
// an element are told apart by `same_place`, beside.mjs.)
//
// THE RUN MERGES THEM as the admin would (`merge_place`, file 10), and nothing takes that back. So it does only what
// is plain, and tells the owner about the rest:
//   both are in the catalogue      the one is merged into the other
//   one of them is                 it stays, and the other is left out: nothing moves
//   neither is                     the one the owner named goes in, and the other is left out
//   anything speaks against it     nothing is done, and the answer is listed
// Nothing here rests on what the run itself would guess of a place, only on what the catalogue holds and people said.
// From then on the run sees the catalogue as if the admin had merged the places before it.
//
// A PLACE IS MEANT BY ANY OF ITS KEYS: one merged before, by a run or by the admin, is the place it went into. So
// answers hang together by the places they name, and the last run's work is no stranger to the next one.
import { keyOf } from './beside.mjs';
import { NOT_A_SOURCE } from './fields.mjs';

const inShort = (key) => (key.startsWith('osm:') ? key.slice('osm:'.length) : key);
const isYes = ({ answer }) => answer === 'yes';
const isNo = ({ answer }) => answer === 'no';
const lineKey = (id) => `site:${id}`;

/** Things that hang together: `add` ties two, `rootOf` names the set one is in. */
const knots = () => {
  const up = new Map();
  const rootOf = (one) => {
    let root = one;
    while (up.has(root)) root = up.get(root);
    return root;
  };
  const add = (a, b) => {
    const [one, other] = [rootOf(a), rootOf(b)];
    if (one !== other) up.set(one, other);
  };
  return { add, rootOf };
};

/**
 * The catalogue's sites. `rows` are what its sources call them, `heldBy` the place of a key, `elementAt` the key of the
 * element a place follows, `lastOf` where a place has gone. An element drawn anew leaves its key where its research is
 * filed and in the row of the line it was joined to (beside.mjs), and by that key the place was asked about: it is heard
 * until something of that key is among the sources again.
 */
const placesIn = (built, state) => {
  const [heldBy, elementAt, centres, rows] = [new Map(), new Map(), new Set(), []];
  const there = new Set([...built.desired, ...built.unread].map(keyOf));
  const isSite = ({ place_table: table }) => table === 'dive_sites';
  const all = [...state.provenance.values()];
  for (const { source, source_id: sourceId, place_id: id, last_values: last } of all.filter(isSite)) {
    const before = source === 'research' ? [sourceId] : (last.drawn_from ?? []);
    for (const key of before.map((one) => `osm:${one}`)) if (!there.has(key)) heldBy.set(key, id);
  }
  for (const row of all.filter(({ source }) => !NOT_A_SOURCE.includes(source))) {
    const { source, source_id: sourceId, place_id: id, last_values: last } = row;
    const key = source === 'osm' ? `osm:${sourceId}` : lineKey(last.our_id);
    if (!isSite(row)) centres.add(key);
    else {
      heldBy.set(key, id);
      rows.push({ key, id, sourceId });
      if (source === 'osm') elementAt.set(id, key);
    }
  }
  const lastOf = (id) => {
    const seen = new Set();
    for (let next = state.places.get(id)?.merged_into; next && !seen.has(next); next = state.places.get(id)?.merged_into) seen.add((id = next));
    return id;
  };
  return { rows, heldBy, elementAt, centres, lastOf };
};

/**
 * What the owner's answers make of the places of this run.
 *
 * @param built what `buildDesired` made of the sources
 * @param hidden the places and new sites that would not be shown, as an earlier try found: none of them can stay
 * @param back the hidden places this run shows again, as an earlier try found: those are merged as well
 * Returns
 *   merges   the catalogue's places to merge, `{ id, into, readAt }`
 *   leftOut  the key of each site that is left out → the place that stays: its id, or its key when it is new
 *   groups   what is one, `{ stays, isNew, letBe }`: the place that stays (as in `leftOut`), and the catalogue's places
 *            that were not merged, each with the answers about it
 *   listed   for the report
 */
export const decideTwins = (built, { onePlace, samePlace }, state, { hidden = new Set(), back = new Set() } = {}) => {
  const listed = { mergedByOwner: [], twinLeftOut: [], answersUnused: [] };
  const decided = { merges: [], leftOut: new Map(), groups: [], listed };
  if (onePlace.size === 0) return decided;

  const { heldBy, elementAt, centres, lastOf } = placesIn(built, state);
  const isSite = ({ table }) => table === 'dive_sites';
  const wantBy = new Map(built.desired.filter(isSite).map((want) => [keyOf(want), want]));
  const waits = new Set(built.unread.filter(isSite).map(keyOf));
  for (const want of built.desired) if (!isSite(want)) centres.add(keyOf(want));

  const problemOf = (key) => {
    if (centres.has(key)) return `${key} is a dive centre`;
    if (!heldBy.has(key)) return undefined;
    const place = state.places.get(lastOf(heldBy.get(key)));
    if (place === undefined) return `the catalogue has lost the place of ${key}`;
    return (place.deleted_at ?? null) === null ? undefined : `the place of ${key} was deleted`;
  };
  /** The place a key is by now, or the key itself where the catalogue holds none. */
  const nodeOf = (key) => (heldBy.has(key) ? lastOf(heldBy.get(key)) : key);
  const unused = ({ key, into, answer }, why) => listed.answersUnused.push({ sourceId: inShort(key), newSourceId: inShort(into), why: `one_place: ${answer}, but ${why}` });

  const yeses = [...onePlace.values()].filter(isYes).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const sound = yeses.filter((answer) => {
    const problem = problemOf(answer.key) ?? problemOf(answer.into);
    if (problem !== undefined) unused(answer, problem);
    return problem === undefined;
  });

  // What would be one if every yes were followed, those about lines too, and those that cannot be. A no between two of
  // it stops it all, also when the two are one by now: a merge cannot be taken back, and an answer can.
  const all = knots();
  for (const { key, into } of yeses) all.add(nodeOf(key), nodeOf(into));
  for (const { id, key } of [...samePlace.values()].filter(isYes)) all.add(nodeOf(lineKey(id)), nodeOf(key));
  const against = new Map();
  for (const [one, other] of [
    ...[...onePlace.values()].filter(isNo).map(({ key, into }) => [key, into]),
    ...[...samePlace.values()].filter(isNo).map(({ id, key }) => [lineKey(id), key]),
  ]) {
    const root = all.rootOf(nodeOf(one));
    if (root === all.rootOf(nodeOf(other))) against.set(root, `${one} and ${other} are two by another answer`);
  }
  for (const answer of [...onePlace.values()].filter(isNo)) if (nodeOf(answer.key) === nodeOf(answer.into)) unused(answer, 'they are one since an earlier run');

  const ties = knots();
  for (const { key, into } of sound) ties.add(nodeOf(key), nodeOf(into));
  const groups = new Map();
  for (const answer of sound) {
    const root = ties.rootOf(nodeOf(answer.key));
    groups.set(root, [...(groups.get(root) ?? []), answer]);
  }
  const isHeld = (node) => state.places.has(node);
  const nameOf = (node) => inShort(elementAt.get(node) ?? node);
  const titleOf = (node) => state.places.get(node)?.values.name ?? wantBy.get(node)?.osm.name;

  for (const said of groups.values()) {
    // The one to stay first: named by an answer as the one that stays, and by none as the one that goes.
    const goes = new Set(said.map(({ key }) => nodeOf(key)));
    const stays = said.map(({ into }) => nodeOf(into));
    const nodes = [...new Set([...stays.filter((node) => !goes.has(node)), ...stays, ...goes])];
    const held = nodes.filter(isHeld);
    const news = nodes.filter((node) => wantBy.has(node) && !isHeld(node));
    const tell = (why) => said.forEach((answer) => unused(answer, why));

    const no = against.get(all.rootOf(nodes[0]));
    if (no !== undefined && nodes.length > 1) {
      tell(no);
      continue;
    }
    // One that is not there may still be what two others have in common.
    const isAlone = held.length + news.length < 2;
    for (const answer of nodes.length > 1 ? said : []) {
      const missing = [answer.key, answer.into].find((key) => !isHeld(nodeOf(key)) && !wantBy.has(key));
      const isLink = said.filter(({ key, into }) => [key, into].includes(missing)).length > 1;
      if (missing !== undefined && (isAlone || !isLink)) unused(answer, waits.has(missing) ? `${missing} waits for its research` : `no source has ${missing}`);
    }
    if (held.length + news.length === 0) continue;
    // A place that is there before one that is not: then there is nothing to move, and nothing to take back.
    const one = [...held, ...news].find((node) => !hidden.has(node) && state.places.get(node)?.approved !== false);
    if (one === undefined) {
      if (nodes.length > 1) tell('as one neither would be shown');
      continue;
    }
    const isNew = !isHeld(one);
    const letBe = [];
    for (const node of held) {
      if (node === one) continue;
      const place = state.places.get(node);
      // A new one goes in only where none of the catalogue's can stay, and nothing is merged into it.
      if (isNew || (place.values.status !== 'active' && !back.has(node))) {
        letBe.push({ id: node, about: said.filter(({ key, into }) => [key, into].some((name) => nodeOf(name) === node)) });
        continue;
      }
      decided.merges.push({ id: node, into: one, readAt: place.readAt });
      listed.mergedByOwner.push({ id: node, sourceId: nameOf(node), newSourceId: nameOf(one), from: titleOf(node), to: titleOf(one) });
    }
    for (const node of news) {
      if (node === one) continue;
      decided.leftOut.set(node, one);
      listed.twinLeftOut.push({ sourceId: inShort(node), newSourceId: nameOf(one) });
    }
    decided.groups.push({ stays: one, isNew, letBe });
  }
  return decided;
};

/** The answers about the places that were let be, for the report: `isActive` is of the catalogue as the run leaves it. */
export const saidOfLetBe = (groups, isActive) =>
  groups.flatMap(({ letBe }) =>
    letBe.flatMap(({ id, about }) =>
      about.map(({ key, into }) => ({
        id,
        sourceId: inShort(key),
        newSourceId: inShort(into),
        why: `one_place: yes, but ${isActive(id) ? 'both are in the catalogue only from this run on: the next one merges them' : 'one of the two is hidden'}`,
      })),
    ),
  );

/** The catalogue with `merges` made, as the database will hold it: places merged into one that goes now go along. */
export const merged = (state, merges) => {
  const intoOf = new Map(merges.map(({ id, into }) => [id, into]));
  const places = [...state.places].map(([id, place]) => {
    const into = intoOf.get(id) ?? intoOf.get(place.merged_into);
    return [id, into === undefined ? place : { ...place, merged_into: into, values: { ...place.values, status: 'merged' } }];
  });
  return { ...state, places: new Map(places) };
};

/** What `buildDesired` made of the sources without the sites left out. */
export const withoutTwins = (built, leftOut) => ({ ...built, desired: built.desired.filter((want) => want.table !== 'dive_sites' || !leftOut.has(keyOf(want))) });

/**
 * The owner's answers for a run that leaves sites out and merges others. A yes about a line and a site left out is one
 * about the site that stays, the last of several, where that one has an element to say it of. `apart` is `samePlace` with every no between two places, of either kind, said of all
 * that is one with the one or the other by these answers, or merged before: the run must not guess a line to be any of
 * them.
 */
export const answersFor = (answers, built, state, leftOut) => {
  const { heldBy, elementAt, lastOf } = placesIn(built, state);
  const samePlace = new Map(answers.samePlace);
  for (const row of [...answers.samePlace.values()].filter(isYes).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    if (!leftOut.has(row.key)) continue;
    const stays = leftOut.get(row.key);
    const key = elementAt.get(stays) ?? stays;
    if (!key.startsWith('osm:')) continue;
    if (!samePlace.has(`${row.id} ${key}`)) samePlace.set(`${row.id} ${key}`, { ...row, key });
    samePlace.delete(`${row.id} ${row.key}`);
  }

  const one = knots();
  for (const [key, id] of heldBy) one.add(key, lastOf(id));
  for (const { key, into } of [...answers.onePlace.values()].filter(isYes)) one.add(key, into);
  const noes = [
    ...[...answers.samePlace.values()].filter(isNo).map(({ id, key, at }) => [lineKey(id), key, at]),
    ...[...answers.onePlace.values()].filter(isNo).map(({ key, into, at }) => [key, into, at]),
  ];
  const [elements, lines] = [new Map(), new Map()];
  const put = (map, root, item) => map.set(root, (map.get(root) ?? new Set()).add(item));
  for (const key of [...heldBy.keys(), ...[...answers.onePlace.values()].flatMap(({ key, into }) => [key, into]), ...noes.flatMap(([a, b]) => [a, b])]) {
    if (key.startsWith('osm:')) put(elements, one.rootOf(key), key);
    else put(lines, one.rootOf(key), key.slice('site:'.length));
  }
  for (const { id, key } of [...answers.samePlace.values()].filter(isYes)) put(lines, one.rootOf(key), id);
  const apart = new Map(samePlace);
  for (const [a, b, at] of noes) {
    for (const [line, element] of [[a, b], [b, a]].map((ends) => ends.map(one.rootOf))) {
      for (const id of lines.get(line) ?? []) for (const key of elements.get(element) ?? []) if (!samePlace.has(`${id} ${key}`)) apart.set(`${id} ${key}`, { id, key, answer: 'no', at });
    }
  }
  return { ...answers, samePlace, apart, leftOut };
};

/**
 * The bans nobody would see: on a site that was left out, or a place that was merged, now or before, where the one it is
 * by now has none. That holds for every place an answer is about, also one that has been taken back since: the merge
 * has not. `idOf` and `noticeOf` are of the catalogue as the run leaves it.
 */
export const bansAside = (built, { onePlace }, leftOut, state, { idOf, noticeOf }) => {
  if (onePlace.size === 0) return [];
  const { rows, elementAt, lastOf } = placesIn(built, state);
  const resultOf = new Map([...built.desired, ...built.others].filter(({ table, result }) => table === 'dive_sites' && result).map((want) => [keyOf(want), want.result]));
  const foundIn = new Map([...state.provenance.values()].filter(({ source }) => source === 'research').map((row) => [row.place_id, row.last_values]));
  /** By its research; and by a person who said so where research did not. */
  const isBanned = ({ key, id }) => {
    const held = state.places.get(id)?.values.notice;
    const result = resultOf.get(key);
    return (result === undefined ? held : result.notice) === 'prohibited' || (held === 'prohibited' && foundIn.get(id)?.notice !== 'prohibited');
  };
  const asked = new Set([...onePlace.values()].flatMap(({ key, into }) => [idOf(key), idOf(into)]));
  return [...asked].filter((id) => id !== null && noticeOf(id) !== 'prohibited').flatMap((id) => {
    const theirs = [...rows.filter((row) => row.id !== id && lastOf(row.id) === id), ...[...leftOut.keys()].filter((key) => idOf(key) === id).map((key) => ({ key, sourceId: inShort(key) }))];
    const name = inShort(elementAt.get(id) ?? [...leftOut.values()].find((stays) => idOf(stays) === id) ?? id);
    return theirs.filter(isBanned).map(({ sourceId }) => ({ id, sourceId: name, newSourceId: sourceId }));
  });
};
