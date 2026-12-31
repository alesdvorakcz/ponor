// The places of the list of other sources (others.mjs) put beside OpenStreetMap's (#236): which are one
// place, which the owner has to be asked about, and whose word on such a place counts.
//
// NOTHING HERE IS GUESSED FROM WHAT A RUN HAPPENS TO SEE. Lines are corrected and taken away, elements are
// renamed, redrawn and deleted, passes are taken out to be made again, and each of those must leave the place
// as it is. So the list's row of a place (`catalogue_provenance`) remembers two things beside its values:
//   our_id      which line it is of, so a line is known whatever its source, its name or the place's id is
//   read_until  the newest pass of research any run has weighed for it, so only a newer one is news
// and the owner's row remembers two:
//   pin_from    the page a confirmed pin is from, for as long as the pin stands
//   said        which answer the pin is by, `about` what and `at` when. A run may not see it any more (a *yes*
//               is about our line, and lines leave), and then an older answer it does see is still over.
//   dived       which answer the word `verified` is by, the same way
// An owner who said nothing this time has taken nothing back: only a newer answer changes what they said.
//
// A catalogue place whose element OpenStreetMap no longer has is still there to be asked about and joined:
// `buildDesired`'s list is given with those too (`gone`), and those nothing was said of are taken out again.
import { isDeepStrictEqual } from 'node:util';

import { NOT_A_SOURCE } from './fields.mjs';
import { OTHER_SOURCES, withPage } from './others.mjs';
import { goesIn } from './plan.mjs';
import { matchPlaces } from './same-place.mjs';
import { spelling } from '../research/text.mjs';
import { betterResult, restated } from './values.mjs';

/** Whether a place is finished with: deleted, or merged into another. */
export const isOver = (place) => (place?.deleted_at ?? null) !== null || place?.values.status === 'merged';

/** The key a place's own source knows it by. */
export const keyOf = ({ source, sourceId, id }) => (source === undefined ? `osm:${sourceId}` : `site:${id}`);
/** The keys of all that is one place in `want`: its own, the line's joined to it, and those of the places left out for being one with it. */
export const keysIn = (want) => [keyOf(want), ...(want.beneath ? [`site:${want.beneath.values.our_id}`] : []), ...(want.twins ?? []).map(keyOf)];

const time = (at) => (at === undefined || at === null ? null : new Date(at).getTime());
const dayOf = (at) => new Date(at).toISOString().slice(0, 10);
const newest = (results) => results.reduce((a, b) => (time(b.researched_at) > time(a.researched_at) ? b : a));

/**
 * Which of a place's two results counts, either null. `stored` is when the pass the catalogue holds was made
 * and `readUntil` the newest pass a run has weighed for the place.
 *   a run that joins the two   a verified one before any other, then the newer
 *   later                      a pass newer than every one weighed so far, whatever it says; else the one held
 * Null when the pass held is in neither: it was taken out to be made again, or left with its line, and its
 * last word stands until a newer one comes. In a run that joins the two, `verdict` is that word.
 */
export const resultOf = (theirs, ours, { isJoin, stored, readUntil, verdict }) => {
  const results = [theirs, ours].filter((result) => result !== null);
  if (results.length === 0) return null;
  const held = time(stored);
  if (held === null) return betterResult(theirs, ours);
  if (!isJoin) {
    const fresh = results.filter((result) => time(result.researched_at) > (time(readUntil) ?? held));
    if (fresh.length > 0) return newest(fresh);
  }
  const itself = results.find((result) => time(result.researched_at) === held) ?? null;
  if (!isJoin) return itself;
  const standing = itself ?? { verdict, researched_at: stored };
  const best = results.reduce(betterResult, standing);
  return best === standing ? itself : best;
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
  // A new place the catalogue's are merged into in this very run has its element, and no row yet (one-place.mjs).
  const comes = new Map(desired.filter((want) => want.becomes !== undefined).map((want) => [want.becomes, want.sourceId]));
  const elementOf = (placeId) => osmRowOf.get(placeId)?.source_id ?? comes.get(placeId);
  const storedAt = (placeId) => state.details.get(placeId)?.researched_at;

  const out = [...desired];
  const at = new Map(desired.map((want, i) => [want.sourceId, i]).filter(([, i]) => desired[i].table === 'dive_sites'));
  const wantOf = (sourceId) => out[at.get(sourceId)];
  const change = (sourceId, parts) => (out[at.get(sourceId)] = { ...wantOf(sourceId), ...parts });

  /** What an answer was given about; one about a place that is one with another now is heard by the other's key (one-place.mjs). */
  const aboutOf = ({ about, id, key }) => about ?? `${id} ${key}`;
  const asked = answers.asked ?? answers.samePlace;
  const answerTo = (other, sourceId) => answers.samePlace.get(`${other.id} osm:${sourceId}`);
  const pinOfLine = ({ osm, from: { page, read_at } }) => ({ location: osm.location, pin_from: { page, read_at } });
  /** What the owner's yes about our line and the element says of the pin (null: OpenStreetMap's), and when. */
  const pinBy = (other, sourceId) => {
    const answer = answerTo(other, sourceId);
    return answer?.answer === 'yes' ? { about: aboutOf(answer), at: answer.at, pin: answer.pin === 'ours' ? pinOfLine(other) : null } : undefined;
  };
  /** A result whose name is not the source's: research read the place by the name it goes by here. */
  const read = (result, want, placeId) => {
    const res = restated(result, researchOf.get(placeId)?.last_values.name);
    return { result: res, research: valuesOf(res, want) };
  };
  const unused = (other, sourceId, why) => listed.answersUnused.push({ id: other.id, sourceId, why: `same_place: ${answerTo(other, sourceId).answer}${why}` });

  /** The elements the owner said our line is. */
  const yesesOf = (other) => [...answers.samePlace.values()].filter(({ id, answer }) => id === other.id && answer === 'yes').map(({ key }) => key.slice('osm:'.length));

  // ---- what the owner said of a place, by a *yes* and by the answers to *where is it* ----
  const placeOf = (want) => want.placeId ?? (want.source === undefined ? ((osmRow(want.sourceId) ?? want.formerly)?.place_id ?? want.line?.placeId) : undefined) ?? want.becomes;
  const linesAt = new Map();
  for (const row of lineRows) linesAt.set(row.place_id, [...(linesAt.get(row.place_id) ?? []), row]);
  const lineBy = new Map(others.map((other) => [other.id, other]));
  /** The elements whose places the admin merged into this one. */
  const mergedElements = (want) => (mergedInto.get(placeOf(want)) ?? []).map(elementOf).filter((sourceId) => sourceId !== undefined);
  /**
   * The keys a place is asked about by: its element's and its lines', those of the places merged into it, and
   * that of an element it was drawn anew from, by which it was asked about then; and those of the places left out
   * for being one with it (one-place.mjs).
   */
  const keysOf = (want) => {
    if (want.table !== 'dive_sites') return [];
    const placeId = placeOf(want);
    const lines = placeId === undefined ? [] : [placeId, ...(mergedInto.get(placeId) ?? [])].flatMap((id) => linesAt.get(id) ?? []);
    const { said, dived } = ownerOf.get(placeId)?.last_values ?? {};
    const drawn = [elementOf(placeId), ...[said?.about, dived?.about].filter((about) => about?.startsWith('osm:')).map((about) => about.slice('osm:'.length))];
    const elements = [...mergedElements(want), ...drawn.filter((sourceId) => sourceId !== undefined && !at.has(sourceId))];
    const ours = [want.beneath?.values.our_id, ...lines.map((row) => row.last_values.our_id)].filter((id) => id !== undefined);
    const lead = keyOf(want);
    const twins = (want.twins ?? []).map(keyOf);
    return [...new Set([lead, ...elements.map((sourceId) => `osm:${sourceId}`), ...ours.map((id) => `site:${id}`), ...twins])];
  };
  const pinOfElement = (sourceId, answered) => ({
    location: at.has(sourceId) ? wantOf(sourceId).osm.location : osmRow(sourceId).last_values.location,
    pin_from: pageOfElement(sourceId, answered),
  });
  const pageOfElement = (sourceId, answered) => ({ page: `https://www.openstreetmap.org/${sourceId}`, read_at: dayOf(answered) });
  /** Where the source a key names has the place; null for the source the place follows anyway. */
  const sourcePin = (want, key, answered) => {
    const id = key.slice(key.indexOf(':') + 1);
    const twin = want.twins?.find((one) => keyOf(one) === key);
    const told = ownerOf.get(placeOf(want))?.last_values;
    if (twin !== undefined) return twin.source === undefined ? { location: twin.osm.location, pin_from: pageOfElement(id, answered) } : pinOfLine(twin);
    // One left out for it that is gone from the map since: the pin it gave stands.
    if (told?.said?.about === key && !at.has(id) && told.pin_from?.page === pageOfElement(id, answered).page) return { location: told.location, pin_from: told.pin_from };
    if (key.startsWith('osm:')) return mergedElements(want).includes(id) ? pinOfElement(id, answered) : null;
    if (want.source !== undefined && want.id === id) return null;
    if (lineBy.has(id)) return pinOfLine(lineBy.get(id));
    // The line has left: the last place the list gave, and its page where the pin has been there since.
    const { location, pin_from } = told ?? {};
    const last = lineOf.get(id)?.last_values.location;
    return last ? { location: last, ...(pin_from && isDeepStrictEqual(last, location) ? { pin_from } : {}) } : null;
  };
  /** Whether an element counted as one with this place before the owner said that it is another: then what they said of it is of that one. */
  const isApart = (want, key) =>
    key.startsWith('osm:') && at.has(key.slice('osm:'.length)) && !keysOf(want).includes(key) && [...answers.onePlace.values()].some((row) => row.answer === 'no' && [row.key, row.into].includes(key));
  /**
   * What the owner decided of where a place is, by the last answer they gave, and that it is a dive site, since its
   * pin was all research doubted (not when they only `moved` it). That holds for a pass made before the answer; a
   * later one speaks for itself, and *no dive site* always does. Undefined when they said nothing, so what they last
   * said stands, and null when they took it back.
   */
  const pinWord = (want) => {
    const placeId = placeOf(want);
    const { location, pin_from, said, dived } = ownerOf.get(placeId)?.last_values ?? {};
    const rows = keysOf(want).map((key) => answers.position.get(key)).filter((row) => row !== undefined);
    /** Whether an answer remembered was given again since, or taken back. */
    const isPast = ({ about }) => rows.some(({ key }) => key === about) || asked.get(about)?.answer === 'no' || isApart(want, about.split(' ').at(-1));
    const yeses = want.yeses ?? [];
    const isNews = yeses.length > 0 || rows.length > 0 || (said !== undefined && (isPast(said) || want.result !== null));
    if (!isNews) return undefined;

    const told = rows.filter(({ answer }) => answer !== 'unknown');
    const pinIn = ({ key, answer, lat, lon, url, at: answered }) =>
      ['here', 'moved'].includes(answer) ? { location: { latitude: lat, longitude: lon }, pin_from: { page: url, read_at: dayOf(answered) } } : sourcePin(want, key, answered);
    const seen = [...yeses, ...told.map((row) => ({ about: row.key, at: row.at, pin: pinIn(row) }))];
    if (said !== undefined && !isPast(said) && !seen.some(({ about }) => about === said.about)) {
      seen.unshift({ ...said, pin: location ? { location, ...(pin_from ? { pin_from } : {}) } : null });
    }
    const latest = (all) => (all.length === 0 ? null : all.reduce((a, b) => (time(b.at) >= time(a.at) ? b : a)));
    const last = latest(seen);

    // The pass that counts, or with none to read the one the catalogue holds.
    const [verdict, made] =
      want.result === null ? [researchOf.get(placeId)?.last_values.research ?? 'no', storedAt(placeId)] : [want.result.verdict, want.result.researched_at];
    const since = [...told.filter(({ answer }) => answer !== 'moved').map(({ key, at: answered }) => ({ about: key, at: answered })), ...(dived === undefined || isPast(dived) ? [] : [dived])];
    const earned = verdict === 'no' ? null : latest(since.filter((one) => time(made) <= time(one.at)));

    const word = { ...last?.pin, ...(earned === null ? {} : { research: 'verified', dived: earned }) };
    // An answer that leaves the pin to its source is remembered only when there is an older one to be over.
    const isPlain = last === null || (seen.length < 2 && last.about !== said?.about);
    if (Object.keys(word).length === 0 && isPlain) return null;
    return last === null ? word : { ...word, said: { about: last.about, at: last.at } };
  };
  /** Whether the owner said that a site is none, by the last answer about it and not about one merged into it; undefined without one. */
  const saidOut = (want) => {
    if (want.table !== 'dive_sites') return undefined;
    const placeId = placeOf(want);
    const lines = [want.beneath?.values.our_id, ...(linesAt.get(placeId) ?? []).map((row) => row.last_values.our_id)].filter((id) => id !== undefined);
    const keys = [keyOf(want), ...lines.map((id) => `site:${id}`), ...(placeId === undefined ? [] : [`osm:${elementOf(placeId)}`])];
    const said = keys.map((key) => answers.leaveOut.get(key)).filter((row) => row !== undefined);
    return said.length === 0 ? undefined : said.reduce((a, b) => (time(b.at) > time(a.at) ? b : a)).answer === 'yes';
  };
  /** All the owner decided of a place, undefined and null as for its pin. */
  const ownerWord = (want) => {
    const before = ownerOf.get(placeOf(want))?.last_values;
    const [pin, isOut] = [pinWord(want), saidOut(want)];
    const status = isOut === undefined ? before?.status : isOut ? 'hidden' : undefined;
    if (pin === undefined && status === before?.status) return undefined;
    const { status: _, ...rest } = (pin === undefined ? before : pin) ?? {};
    const word = { ...rest, ...(status === undefined ? {} : { status }) };
    return Object.keys(word).length === 0 ? null : word;
  };
  const ownersOf = (want) => {
    const word = ownerWord(want);
    return word === undefined ? ownerOf.get(placeOf(want))?.last_values : word;
  };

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
  for (const [sourceId, i] of at) {
    const placeId = placeOf(desired[i]);
    nameBy(`osm:${sourceId}`, namesFrom(desired[i], placeId), (desired[i].twins ?? []).map((twin) => namesFrom(twin)));
    // What is one with it by the owner's word is one place with it under its name as well.
    const theirs = (mergedInto.get(placeId) ?? []).filter((id) => answers.stands?.has(`osm:${elementOf(id)}`));
    for (const merged of theirs) nameBy(`osm:${sourceId}`, rows.filter((row) => row.place_id === merged && row.source !== 'owner').map(({ last_values: last }) => [last.name, last.alt_names]));
  }

  /** Our line and the element are one place: it follows the element, and research and pins are weighed for both. */
  const joined = new Set();
  const join = (other, sourceId, yes = pinBy(other, sourceId)) => {
    const want = wantOf(sourceId);
    const placeId = (osmRow(sourceId) ?? want.formerly)?.place_id ?? other.placeId;
    const isJoin = other.row === undefined || (osmRow(sourceId) === undefined && want.formerly === undefined);
    const readUntil = other.row?.last_values.read_until;
    const verdict = researchOf.get(placeId)?.last_values.research;
    const result = resultOf(want.result, other.result, { isJoin, stored: storedAt(placeId), readUntil, verdict });
    const aside = result === want.result ? other.result : want.result;
    if (aside?.notice === 'prohibited' && result?.notice !== 'prohibited') listed.banAside.push({ id: placeId ?? other.id, sourceId, newSourceId: other.sourceId });
    const weighed = [want.result, other.result].filter((one) => one !== null).map((one) => time(one.researched_at));
    const until = Math.max(...weighed, time(readUntil) ?? -Infinity);
    const values = { ...other.osm, our_id: other.id, ...(until === -Infinity ? {} : { read_until: new Date(until).toISOString() }) };
    change(sourceId, {
      ...(result === null ? { result: null, research: null } : result === want.result ? {} : read(other.result, want, placeId)),
      id: want.id ?? other.id,
      beneath: { source: other.source, sourceId: other.sourceId, values, formerly: other.formerly },
      yeses: [...(want.yeses ?? []), ...(yes === undefined ? [] : [yes])],
      line: other,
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

  // A line the admin merged into the place of an element: the owner's yes goes along.
  for (const [other, survivor] of mergedLines) {
    for (const sourceId of yesesOf(other)) if (sourceId !== survivor) unused(other, sourceId, ', but our place was merged into another');
    const yes = at.has(survivor) ? pinBy(other, survivor) : undefined;
    if (yes !== undefined) change(survivor, { yeses: [yes, ...(wantOf(survivor).yeses ?? [])] });
  }
  for (const other of open) {
    // …and the other way round: the element's place was merged into ours.
    for (const merged of mergedInto.get(other.placeId) ?? []) {
      const from = elementOf(merged);
      const answer = from === undefined ? undefined : answerTo(other, from);
      if (answer?.answer !== 'yes') continue;
      other.yeses = [...(other.yeses ?? []), { about: aboutOf(answer), at: answer.at, pin: answer.pin === 'osm' ? pinOfElement(from, answer.at) : null }];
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
  const pinOf = (want) => ownersOf(want)?.location ?? (want.gone ? state.places.get(placeOf(want)).values.location : null) ?? want.osm.location;
  // One the owner said is no dive site is no dive site's twin either, whatever it is called.
  const isLeftOut = (want) => ownersOf(want)?.status === 'hidden';
  const found = matchPlaces(
    [...byKey].filter(([, other]) => !isLeftOut(other)).map(([key, other]) => ({ key, names: names.get(key), location: pinOf(other) })),
    candidates.filter((sourceId) => !isLeftOut(wantOf(sourceId))).map((sourceId) => ({ key: `osm:${sourceId}`, names: names.get(`osm:${sourceId}`), location: pinOf(wantOf(sourceId)) })),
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
      if (isHeld || goesIn({ ...wantOf(sourceId), owner: ownerWord(wantOf(sourceId)) })) waiting.add(other);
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
  for (const sourceId of at.keys()) {
    const placeId = osmRow(sourceId)?.place_id;
    const want = wantOf(sourceId);
    if (!linesAt.has(placeId) || joined.has(sourceId) || want.result === null) continue;
    const readUntil = linesAt.get(placeId).map((row) => row.last_values.read_until).reduce((a, b) => ((time(b) ?? 0) > (time(a) ?? 0) ? b : a));
    const result = resultOf(want.result, null, { isJoin: false, stored: storedAt(placeId), readUntil });
    if (result === null) change(sourceId, { result: null, research: null });
  }

  const wants = [...out.filter((want) => want !== null), ...rest, ...byKey.values()]
    .filter((want) => !waiting.has(want))
    .map((want) => ({ ...want, owner: ownerWord(want) }))
    .filter((want) => !want.gone || want.result !== null || want.beneath !== undefined || want.owner !== undefined);
  const isDone = (want) => isOver(state.places.get(placeOf(want)));
  const about = new Set(wants.filter((want) => !isDone(want)).flatMap(keysOf));
  const isIn = (all, key) => all.some((want) => keysOf(want).includes(key));
  const centres = new Set(desired.filter(({ table }) => table === 'dive_centers').map(({ sourceId }) => `osm:${sourceId}`));
  for (const [key, { answer }] of answers.position) {
    const [source, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    const isNoSite = wants.some((want) => keysOf(want).includes(key) && want.research?.status === 'hidden');
    if (about.has(key) && !isNoSite) continue;
    const because = [
      [isNoSite, ', but research found no dive site'],
      [centres.has(key), ', but it is a dive centre'],
      [isIn([...waiting], key), ', but the place waits for a same_place answer first'],
      [isIn(wants.filter(isDone), key), ', but the place was deleted, or merged into one no source has'],
      [true, ''],
    ].find(([is]) => is)[1];
    listed.answersUnused.push({ ...(source === 'site' ? { id } : { sourceId: id }), why: `position: ${answer}${because}` });
  }
  return {
    // The page a confirmed pin is from is among the place's sources, whoever the place is credited to.
    desired: wants.map((want) => {
      const page = ownersOf(want)?.pin_from;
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
