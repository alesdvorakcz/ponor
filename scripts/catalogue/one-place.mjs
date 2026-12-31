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
import { keyOf } from './beside.mjs';
import { goesIn } from './plan.mjs';

const isDeleted = (place) => (place?.deleted_at ?? null) !== null;
const inShort = (key) => key.slice('osm:'.length);
const time = ({ at }) => Date.parse(at);

/** The sites said to be one, in groups of keys: the first of a group is to stay, the next one where it cannot. */
export const groupsOf = (onePlace) => {
  const yeses = [...onePlace.values()].filter(({ answer }) => answer === 'yes').sort((a, b) => time(b) - time(a));
  const groups = new Map();
  for (const { key, into } of yeses) {
    const together = new Set([key, into].flatMap((one) => [one, ...(groups.get(one) ?? [])]));
    for (const one of together) groups.set(one, together);
  }
  return [...new Set(groups.values())].map((group) => {
    const said = yeses.filter(({ key }) => group.has(key));
    const goes = new Set(said.map(({ key }) => key));
    const stays = said.map(({ into }) => into);
    return { said, keys: [...new Set([...stays.filter((key) => !goes.has(key)), ...stays, ...goes])] };
  });
};

/**
 * What the owner's answers make of the places of this run.
 *
 * @param wants what `withState` makes of the sources before anything is merged
 * @param known the keys of every site OpenStreetMap has: one that is no want waits for an answer first
 * @param without the groups (`groups` of an earlier call) that are not to be made one after all
 * Returns
 *   merges   the catalogue's places to merge, `{ id, into, readAt }`
 *   leftOut  the ones it does not hold: the key of each → the key of the one that stays
 *   twins    by the key of the place that stays, what was left out for it
 *   ids      by its key, the id of a new place something is merged into
 *   groups   what was made one, `{ group, stays }`, with the key of the one that stays
 */
export const decideTwins = (wants, { onePlace, known, without = new Set(), state, newId }) => {
  const listed = { mergedByOwner: [], twinLeftOut: [], banAside: [], answersUnused: [] };
  const decided = { merges: [], leftOut: new Map(), twins: new Map(), ids: new Map(), groups: [], listed };
  if (onePlace.size === 0) return decided;

  const rowsOf = (source, table = 'dive_sites') => [...state.provenance.values()].filter((row) => row.source === source && row.place_table === table);
  const [foundIn, saidOf] = ['research', 'owner'].map((source) => new Map(rowsOf(source).map((row) => [row.place_id, row.last_values])));
  const heldBy = new Map(rowsOf('osm').map((row) => [`osm:${row.source_id}`, row.place_id]));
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
  /** Whether a place of the catalogue is shown once this run is written: what hid it may be over, and what hides it new. */
  const isShownAfter = ({ values: { status }, approved }, want, id) => {
    const before = [foundIn.get(id), saidOf.get(id)].map((last) => last?.status);
    const now = [want?.research?.status ?? before[0], want?.owner === undefined ? before[1] : want.owner?.status];
    return approved !== false && !now.includes('hidden') && (status === 'active' || (status === 'hidden' && before.includes('hidden')));
  };
  const member = (key) => {
    const [want, own] = [wantBy.get(key), ownPlaceOf(key)];
    const id = lastOf(placeOf(key));
    const place = state.places.get(id);
    const problem = [
      [centres.has(key), `${key} is a dive centre`],
      [isDeleted(place), `the place of ${key} was deleted`],
      [place === undefined && want === undefined, known.has(key) ? `${key} waits to be told from another place first` : `no source has ${key}`],
    ].find(([is]) => is)?.[1];
    const isShown = problem === undefined && (place === undefined ? goesIn(want) : isShownAfter(place, want, id));
    return { key, want, own, id, place, problem, isShown, name: place?.values.name ?? want?.osm.name };
  };
  const unused = ({ key, into, answer }, why) => listed.answersUnused.push({ sourceId: inShort(key), newSourceId: inShort(into), why: `one_place: ${answer}, but ${why}` });

  for (const { said, keys } of groupsOf(onePlace)) {
    const members = keys.map(member);
    const problems = new Map(members.map(({ key, problem }) => [key, problem]));
    for (const answer of said) {
      const problem = problems.get(answer.key) ?? problems.get(answer.into);
      if (problem !== undefined) unused(answer, problem);
    }
    const stays = members.find(({ isShown }) => isShown);
    if (stays === undefined) continue;
    const group = keys.join(' ');
    if (without.has(group)) {
      for (const answer of said) unused(answer, 'the one that stays would not be shown');
      continue;
    }

    const isNew = stays.place === undefined;
    const into = isNew ? newId() : stays.id;
    decided.groups.push({ group, stays: stays.key });
    // What the place is planned from: the element of the one it was merged into, where it was.
    const lead = isNew ? stays.want : sites.find((want) => placeOf(keyOf(want)) === into);
    for (const one of members) {
      if (one === stays || one.problem !== undefined) continue;
      const item = { sourceId: inShort(one.key), newSourceId: inShort(stays.key) };
      const isOne = one.id === into;
      if (one.own === undefined) {
        decided.leftOut.set(one.key, stays.key);
        // One whose element is gone has nobody to tell: it keeps what it was told before.
        if (lead !== undefined) decided.twins.set(keyOf(lead), [...(decided.twins.get(keyOf(lead)) ?? []), one.want]);
        listed.twinLeftOut.push(item);
      } else if (!isOne && one.own !== one.id) {
        for (const answer of said) if ([answer.key, answer.into].includes(one.key)) unused(answer, `the place of ${one.key} was merged into another`);
        continue;
      } else if (!isOne && !one.isShown) continue;
      else if (!isOne) {
        decided.merges.push({ id: one.id, into, readAt: one.place.readAt });
        if (isNew) decided.ids.set(stays.key, into);
        listed.mergedByOwner.push({ id: one.id, ...item, from: one.name, to: stays.name });
      }
      if (one.want?.result?.notice === 'prohibited' && lead?.result?.notice !== 'prohibited') listed.banAside.push({ id: into, sourceId: item.newSourceId, newSourceId: item.sourceId });
    }
  }
  for (const answer of [...onePlace.values()].filter((one) => one.answer === 'no')) {
    const [one, other] = [answer.key, answer.into].map(member);
    if (one.own !== undefined && other.own !== undefined && one.id === other.id) unused(answer, 'they are one since an earlier run');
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
export const withoutTwins = (built, { leftOut, twins, ids }) => ({
  ...built,
  desired: built.desired
    .filter((want) => want.table !== 'dive_sites' || !leftOut.has(keyOf(want)))
    .map((want) => {
      const [id, theirs] = want.table === 'dive_sites' ? [ids.get(keyOf(want)), twins.get(keyOf(want))] : [];
      return { ...want, ...(theirs === undefined ? {} : { twins: theirs }), ...(id === undefined ? {} : { id, becomes: id }) };
    }),
});

/** The owner's answers with what they said of a line and a place left out said of the one that stays. The later one counts. */
export const saidOfTwins = (answers, leftOut) => {
  const samePlace = new Map();
  for (const row of [...answers.samePlace.values()].sort((a, b) => time(a) - time(b))) {
    const key = leftOut.get(row.key) ?? row.key;
    samePlace.set(`${row.id} ${key}`, { ...row, key });
  }
  return { ...answers, samePlace };
};
