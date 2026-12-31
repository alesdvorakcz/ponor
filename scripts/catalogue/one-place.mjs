// Two of OpenStreetMap's sites the owner says are one (#236, `one_place` in answers.mjs): the point and the outline
// of a reef, a wreck and the buoys above it. Nothing but a person can tell. (A line of the list of other sources and
// an element are told apart by `same_place`, beside.mjs.)
//
// THE RUN MERGES THEM as the admin would (`merge_place`, file 10): the dives follow, and nothing takes it back. So
// it is made sure of before anything is planned, and from then on the run sees the catalogue as if the admin had
// merged them before it. Of a place the catalogue does not hold yet there is nothing to merge: it is left out, and
// what the owner said of it is said of the one that stays.
//
// WHICH ONE STAYS is `into`, and of several in a row the last. One that would not be shown cannot be it (research
// found no dive site there, or has not verified the wreck; the owner left it out; the admin hid it): then the next
// one stays, for the place is there all the same. A hidden one is not merged: it is out of the way, and when it
// comes back it is asked about again. What the catalogue holds may have been merged already, by an earlier run or
// by the admin: the place it went into is meant then.
//
// WHAT THE OWNER SAID OF ONE OF THEM IS SAID OF THE PLACE: where it is, and which line of the list it is or is not.
// It is heard by the key of the one that stays (`stands`), for as long as the answers make them one.
import { keyOf } from './beside.mjs';
import { goesIn } from './plan.mjs';

const isDeleted = (place) => (place?.deleted_at ?? null) !== null;
const inShort = (key) => key.slice('osm:'.length);
const time = ({ at }) => Date.parse(at);
const isYes = ({ answer }) => answer === 'yes';
const isNo = ({ answer }) => answer === 'no';
const newestFirst = (rows) => [...rows].sort((a, b) => time(b) - time(a));

/** What `links` (pairs) hold together, as sets. */
const setsOf = (links) => {
  const setOf = new Map();
  for (const pair of links) {
    const together = new Set(pair.flatMap((one) => [one, ...(setOf.get(one) ?? [])]));
    for (const one of together) setOf.set(one, together);
  }
  return [...new Set(setOf.values())];
};

/** The keys the answers `said` are about: the one to stay first, and then the next ones where it cannot. */
const inOrder = (said, nodeOf) => {
  const goes = new Set(said.map(({ key }) => nodeOf(key)));
  const stays = said.map(({ into }) => into);
  return [...new Set([...stays.filter((key) => !goes.has(nodeOf(key))), ...stays, ...said.map(({ key }) => key)])];
};

/**
 * What the owner's answers make of the places of this run.
 *
 * @param wants what `withState` makes of the sources before anything is merged
 * @param known the keys of every site OpenStreetMap has: one that is no want waits for an answer first
 * @param without the groups (`groups` of an earlier call) that are not to be made one after all
 * Returns
 *   merges   the catalogue's places to merge, `{ id, into, readAt }`. None goes into one that goes itself.
 *   leftOut  the keys of the ones it does not hold
 *   stands   the key of every one that is not there by itself any more → the key of the one that stays
 *   twins    by the key of the place that stays, what was left out for it
 *   ids      by its key, the id of a new place something is merged into
 *   groups   what was made one, `{ group, stays, id, isGuess }`: the key of the one that stays, its id unless it is
 *            new, and whether that is a place this run only takes it for
 */
export const decideTwins = (wants, { onePlace, samePlace, known, without = new Set(), state, newId }) => {
  const listed = { mergedByOwner: [], twinLeftOut: [], banAside: [], answersUnused: [] };
  const decided = { merges: [], leftOut: new Set(), stands: new Map(), twins: new Map(), ids: new Map(), groups: [], listed };
  if (onePlace.size === 0) return decided;

  const rowsOf = (source, table = 'dive_sites') => [...state.provenance.values()].filter((row) => row.source === source && row.place_table === table);
  const [foundIn, saidOf] = ['research', 'owner'].map((source) => new Map(rowsOf(source).map((row) => [row.place_id, row.last_values])));
  const heldBy = new Map(rowsOf('osm').map((row) => [`osm:${row.source_id}`, row.place_id]));
  const keyAt = new Map([...heldBy].map(([key, id]) => [id, key]));
  const centres = new Set([...rowsOf('osm', 'dive_centers').map((row) => `osm:${row.source_id}`), ...wants.filter(({ table }) => table === 'dive_centers').map(keyOf)]);
  const sites = wants.filter(({ table, source }) => table === 'dive_sites' && source === undefined);
  const wantBy = new Map(sites.map((want) => [keyOf(want), want]));

  // An element drawn anew is of a place its key does not name yet. So is one this run would join to a place of the
  // list, but that is only the run's own guess: one to stay is that place, and one to go leaves it alone.
  const ownPlaceOf = (key) => heldBy.get(key) ?? wantBy.get(key)?.formerly?.place_id;
  const placeOf = (key) => ownPlaceOf(key) ?? wantBy.get(key)?.line?.placeId;
  const lastOf = (id) => {
    const seen = new Set();
    for (let next = state.places.get(id)?.merged_into; next && !seen.has(next); next = state.places.get(id)?.merged_into) seen.add((id = next));
    return id;
  };
  /**
   * Whether a place of the catalogue is shown once this run is written. What hid it may be over and what hides it
   * new, by plan.mjs' rule: one a person hid or showed against what the sources said stays as they left it.
   */
  const isShownAfter = ({ values: { status }, approved }, want, id) => {
    const wordOf = (...words) => (words.includes('hidden') ? 'hidden' : 'active');
    const [found, said] = [foundIn.get(id)?.status, saidOf.get(id)?.status];
    const before = wordOf(found, said);
    const now = wordOf(want?.research?.status ?? found, want?.owner === undefined ? said : want.owner?.status);
    return approved !== false && (status === before ? now : status) === 'active';
  };
  /** Whether diving at a place is banned: by its research, or by a person who said so where research did not. */
  const isBanned = (want, id) => {
    const held = state.places.get(id)?.values.notice;
    return (want?.result ? want.result.notice : held) === 'prohibited' || (held === 'prohibited' && foundIn.get(id)?.notice !== 'prohibited');
  };
  const member = (key) => {
    const [want, own] = [wantBy.get(key), ownPlaceOf(key)];
    const id = lastOf(placeOf(key));
    const place = state.places.get(id);
    const isThere = place !== undefined || want !== undefined;
    const problem = [
      [centres.has(key), `${key} is a dive centre`],
      [own !== undefined && place === undefined, `the catalogue has lost the place of ${key}`],
      [isDeleted(place), `the place of ${key} was deleted`],
      [!isThere && known.has(key), `${key} waits to be told from another place first`],
    ].find(([is]) => is)?.[1];
    const isShown = isThere && problem === undefined && (place === undefined ? goesIn(want) : isShownAfter(place, want, id));
    // The place it is, by whatever key; its own key where the catalogue holds none.
    return { key, node: own === undefined ? key : id, want, own, id, place, isThere, problem, isShown, isBanned: isBanned(want, own ?? id), name: place?.values.name ?? want?.osm.name };
  };
  const members = new Map([...onePlace.values()].flatMap(({ key, into }) => [key, into]).map((key) => [key, member(key)]));
  const unused = ({ key, into, answer }, why) => listed.answersUnused.push({ sourceId: inShort(key), newSourceId: inShort(into), why: `one_place: ${answer}, but ${why}` });

  // The answers that hold two places together. One about a place that is none, or that somebody merged elsewhere
  // since, holds nothing: what else was said to be one with it is not one with the other for that. Nor is it
  // through one no source has, unless that one is said to be a place that is there, as one left out once was.
  const sound = newestFirst([...onePlace.values()].filter(isYes)).filter((answer) => {
    const [goes, stays] = [members.get(answer.key), members.get(answer.into)];
    const isElsewhere = goes.own !== undefined && goes.own !== goes.id && goes.id !== stays.id;
    const problem = goes.problem ?? stays.problem ?? (isElsewhere ? `the place of ${goes.key} was merged into another` : undefined);
    if (problem !== undefined) unused(answer, problem);
    else for (const one of [goes, stays]) if (!one.isThere) unused(answer, `no source has ${one.key}`);
    return problem === undefined;
  });
  const leads = (key, seen = new Set()) => members.get(key).isThere || (!seen.has(key) && sound.some((answer) => answer.key === key && leads(answer.into, new Set([...seen, key]))));
  const holds = sound.filter(({ into }) => leads(into));
  // The place a key is by now, also of one no answer here names: the admin may have merged it into one of these.
  const nodeOf = (key) => members.get(key)?.node ?? lastOf(heldBy.get(key));
  const nodesOf = ({ key, into }) => [key, into].map(nodeOf);
  for (const answer of [...onePlace.values()].filter(isNo)) {
    const [one, other] = nodesOf(answer);
    if (one === other) unused(answer, 'they are one since an earlier run');
  }
  // What keeps two places apart: a no about the two, and one about a line of the list that is one with the other.
  const linePlaces = new Map([...state.provenance.values()].filter(({ last_values: last }) => last.our_id).map((row) => [row.last_values.our_id, lastOf(row.place_id)]));
  const nos = [
    ...[...onePlace.values()].filter(isNo).map((answer) => ({ nodes: nodesOf(answer), names: [answer.key, answer.into] })),
    ...[...samePlace.values()].filter(isNo).map(({ id, key }) => ({ nodes: [linePlaces.get(id), nodeOf(key)], names: [`site:${id}`, key] })),
  ].filter(({ nodes: [one, other] }) => one !== other && other !== undefined);

  for (const nodes of setsOf(holds.map(nodesOf))) {
    const said = holds.filter((answer) => nodes.has(nodesOf(answer)[0]));
    const all = inOrder(said, nodeOf).map((key) => members.get(key));
    const against = nos.find((no) => no.nodes.every((node) => nodes.has(node)));
    const group = all.map(({ key }) => key).join(' ');
    const stays = all.find(({ isShown }) => isShown);
    const why =
      against !== undefined
        ? `${against.names.join(' and ')} are two by another answer`
        : stays === undefined
          ? 'neither would be shown'
          : without.has(group)
            ? 'this run would leave no place to be seen, or make it another one'
            : undefined;
    if (why !== undefined) {
      for (const answer of said) if (members.get(answer.key).isThere && members.get(answer.into).isThere) unused(answer, why);
      continue;
    }

    const isNew = stays.place === undefined;
    const into = isNew ? newId() : stays.id;
    decided.groups.push({ group, stays: stays.key, id: isNew ? undefined : into, isGuess: !isNew && stays.own === undefined });
    // What the place is planned from: the element of the one it was merged into, where it was.
    const lead = isNew ? stays.want : sites.find((want) => placeOf(keyOf(want)) === into);
    const isShownBanned = isBanned(lead, into);
    // By its own element, whichever key the answers name the place by: they may name one merged into it.
    const nameOf = ({ key, id }) => inShort(keyAt.get(id) ?? key);
    for (const one of all) {
      if (one === stays) continue;
      const item = { sourceId: inShort(one.key), newSourceId: inShort(stays.key) };
      if (one.own === undefined && one.want !== undefined) {
        decided.leftOut.add(one.key);
        // One whose element is gone has nobody to tell: it keeps what it was told before.
        if (lead !== undefined) decided.twins.set(keyOf(lead), [...(decided.twins.get(keyOf(lead)) ?? []), one.want]);
        listed.twinLeftOut.push(item);
      } else if (one.own !== undefined && one.id !== into) {
        if (!one.isShown) {
          for (const answer of said) if ([answer.key, answer.into].includes(one.key)) unused(answer, `the place of ${one.key} is hidden`);
          continue;
        }
        if (!decided.merges.some(({ id }) => id === one.id)) {
          decided.merges.push({ id: one.id, into, readAt: one.place.readAt });
          listed.mergedByOwner.push({ id: one.id, sourceId: nameOf(one), newSourceId: nameOf(stays), from: one.name, to: stays.name });
          if (isNew) decided.ids.set(stays.key, into);
        }
      }
      decided.stands.set(one.key, stays.key);
      if (one.isBanned && !isShownBanned) listed.banAside.push({ ...(isNew && !decided.ids.has(stays.key) ? {} : { id: into }), sourceId: item.newSourceId, newSourceId: item.sourceId });
    }
    if (stays.isBanned && !isShownBanned) listed.banAside.push({ ...(isNew ? {} : { id: into }), sourceId: nameOf(stays), newSourceId: inShort(stays.key) });
  }
  return decided;
};

/** The catalogue with `merges` made, as the database will hold it: places merged into one that goes now go along. */
export const merged = (state, merges) => {
  const intoOf = new Map(merges.map(({ id, into }) => [id, into]));
  const places = [...state.places].map(([id, place]) => {
    const into = intoOf.get(id) ?? intoOf.get(place.merged_into);
    return [id, into === undefined ? place : { ...place, merged_into: into, values: { ...place.values, status: 'merged' } }];
  });
  return { ...state, places: new Map(places) };
};

/** What `buildDesired` made of the sources without the places left out, and with what is known of them given to the ones that stay. */
export const withoutTwins = (built, { leftOut, twins, ids }) => {
  const given = (wants) =>
    wants
      .filter((want) => want.table !== 'dive_sites' || !leftOut.has(keyOf(want)))
      .map((want) => {
        const [id, theirs] = want.table === 'dive_sites' ? [ids.get(keyOf(want)), twins.get(keyOf(want))] : [];
        return { ...want, ...(theirs === undefined ? {} : { twins: theirs }), ...(id === undefined ? {} : { id, becomes: id }) };
      });
  return { ...built, desired: given(built.desired), unread: given(built.unread) };
};

/** One answer about a line of the list by the key it is heard by; `about` is what it was given about. */
const heardBy = (row, key) => ({ ...row, key, about: row.about ?? `${row.id} ${row.key}` });
const rowsBy = (rows) => new Map(rows.map((row) => [`${row.id} ${row.key}`, row]));

/** The owner's answers with what they said of a line and a place that goes said of the one that stays. The later one counts. */
export const saidOfTwins = (answers, stands) => ({
  ...answers,
  stands,
  asked: answers.samePlace,
  samePlace: rowsBy([...answers.samePlace.values()].sort((a, b) => time(a) - time(b)).map((row) => heardBy(row, stands.get(row.key) ?? row.key))),
});

/**
 * The owner's answers for the first look, when nobody knows yet which one stays: a line that is not one of them is
 * none of them, and a yes to one is over once a no to another came later.
 */
export const saidOfAll = (answers) => {
  const yeses = [...answers.onePlace.values()].filter(isYes);
  const samePlace = new Map(answers.samePlace);
  for (const keys of setsOf(yeses.map(({ key, into }) => [key, into]))) {
    const about = [...answers.samePlace.values()].filter(({ key }) => keys.has(key));
    for (const id of new Set(about.map((row) => row.id))) {
      const last = newestFirst(about.filter((row) => row.id === id))[0];
      for (const key of keys) {
        if (isNo(last)) samePlace.set(`${id} ${key}`, heardBy(last, key));
        else if (key !== last.key) samePlace.delete(`${id} ${key}`);
      }
    }
  }
  return { ...answers, asked: answers.samePlace, samePlace };
};
