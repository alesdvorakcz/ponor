// What the import takes from the research of dive centres (#235, #236): `ponor-research/centres/*.json`,
// scripts/research/centre-schema.json.
//
// A FIELD NOBODY FILLED IS FILLED, AND NOTHING ELSE. What OpenStreetMap or a person gives stands, and where a
// centre's own pages say otherwise, centre-review.mjs tells it and nothing here does. `services` and `agencies`
// are the exception: research's are added to OpenStreetMap's, as neither source says that its list is whole.
// What research filled in stays research's when OpenStreetMap gives another value later, since it stood on the
// centre's own website; OpenStreetMap's is filed. So the layer is worked out against the last one.
//
// ONLY FROM A WEBSITE THAT IS PROVEN THE CENTRE'S OWN: we held its address, a contact we hold stands on it, or the
// owner said so. An answer is about one website. When a later pass finds another, it is asked about again.
//
// Research's word is a provenance row of its own (`centre_research`), for an element can turn from a site into a
// centre. The owner's (`owner`) holds what they decided of a centre: `website`, their yes to one that replaces a
// dead one, and `status`, that the centre does not belong in the catalogue.
import { proofOf } from '../research/centre-review.mjs';
import { centreSchemaErrors } from '../research/centre-check.mjs';
import { urlKey } from '../research/centre-values.mjs';
import { CAPS } from './caps.mjs';
import { isOver } from './beside.mjs';
import { CENTRE_FOUND, SET_FIELDS } from './fields.mjs';
import { readFolder } from './research.mjs';

const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);
const isSet = (field) => SET_FIELDS.includes(field);

/** Every centre's result in `dir`, each checked against the schema; one bad file stops the run. */
export const readCentreResults = (dir) => readFolder(dir, (result) => centreSchemaErrors(result)[0] ?? null);

const published = (result, field) => result.facts.filter((fact) => fact.field === field && fact.published).map(({ value }) => value);

/** Whether the owner's answer is about a website this result gives. */
const isAbout = (result, answer) => published(result, 'website').some((url) => urlKey(url) === urlKey(answer.url));

/** Whether a centre's pages are its own, by what we hold and by the owner's answer about its website. */
export const isProven = (result, answer) => {
  if (answer !== undefined && isAbout(result, answer)) return answer.answer === 'yes';
  return ['held', 'contact'].includes(proofOf(result));
};

/**
 * What a centre's own pages say in the fields the import may fill, or null when they are not proven its own.
 * Opening hours are every line there is of them, as a website gives them day by day, and none when the cap
 * would cut them: *Monday: closed* alone is worse than nothing.
 */
export const centreFacts = (result, answer) => {
  if (!isProven(result, answer)) return null;
  const all = (field) => [...new Set(published(result, field))];
  const hours = all('opening_hours').join('; ');
  return {
    ...Object.fromEntries(CENTRE_FOUND.map((field) => [field, isSet(field) ? all(field) : (all(field)[0] ?? null)])),
    opening_hours: hours === '' || Array.from(hours).length > CAPS.dive_centers.opening_hours.text ? null : hours,
  };
};

/**
 * Research's layer over what OpenStreetMap says of a centre: the fields it fills, those it filled before
 * (`before`, its last layer), and its members of the sets.
 */
export const fillCentre = (osm, facts, before) =>
  Object.fromEntries(CENTRE_FOUND.filter((field) => !isEmpty(facts?.[field]) && (isSet(field) || isEmpty(osm[field]) || !isEmpty(before?.[field]))).map((field) => [field, facts[field]]));

const isDead = (result) => result.signs.some(({ kind, evidence_check: check }) => kind === 'dead_website' && check === 'found');

/**
 * OpenStreetMap's centres (`desired`, of them only the centres are touched) with what research found and the
 * owner decided of each, and those the catalogue has and OpenStreetMap no longer does, where there is a word
 * about one. A result that is not there was taken out to be made again, and leaves both as they are.
 */
export const withCentres = (desired, { results, answers, state }) => {
  const resultOf = new Map(results.map((result) => [result.key, result]));
  const rowsOf = (source) => new Map([...state.provenance.values()].filter((row) => row.source === source).map((row) => [row.place_id, row.last_values]));
  const [foundIn, saidOf] = [rowsOf('centre_research'), rowsOf('owner')];
  const keyOf = ({ sourceId }) => `osm:${sourceId}`;
  const isCentre = ({ table }) => table === 'dive_centers';

  const there = new Set(desired.filter(isCentre).map(keyOf));
  const gone = [...state.provenance.values()]
    .filter(({ source, place_table: table, source_id: sourceId }) => source === 'osm' && table === 'dive_centers' && !there.has(`osm:${sourceId}`))
    .filter(({ place_id: id }) => state.places.has(id) && !isOver(state.places.get(id)))
    .map(({ source_id: sourceId, last_values: osm }) => ({ table: 'dive_centers', sourceId, kind: 'centre', osm, research: null, result: null, gone: true }))
    .filter((want) => [resultOf, answers.leaveOut, answers.website].some((about) => about.has(keyOf(want))));

  const listed = { answersUnused: [] };
  const counts = { read: 0, proven: 0, filled: 0 };
  const layered = (want) => {
    const key = keyOf(want);
    const placeId = state.provenance.get(key)?.place_id;
    const result = resultOf.get(key);
    const [leaveOut, website] = [answers.leaveOut.get(key), answers.website.get(key)];
    const facts = result === undefined ? null : centreFacts(result, website);
    const research = result === undefined ? null : fillCentre(want.osm, facts, foundIn.get(placeId));
    if (result !== undefined) counts.read += 1;
    if (facts !== null) counts.proven += 1;
    counts.filled += Object.keys(research ?? {}).filter((field) => !isSet(field)).length;

    const isUnheard = website !== undefined && result !== undefined && !isAbout(result, website);
    if (isUnheard) listed.answersUnused.push({ sourceId: want.sourceId, why: `website: ${website.answer}, but its research has another website, or none` });

    const said = saidOf.get(placeId) ?? {};
    const owner = {
      status: leaveOut === undefined ? said.status : leaveOut.answer === 'yes' ? 'hidden' : undefined,
      website: website === undefined || (result === undefined && website.answer === 'yes') ? said.website : website.answer === 'yes' && !isUnheard && isDead(result) ? website.url : undefined,
    };
    const word = Object.fromEntries(Object.entries(owner).filter(([, value]) => !isEmpty(value)));
    return { ...want, research, owner: Object.keys(word).length === 0 ? null : word };
  };

  const out = [...desired, ...gone].map((want) => (isCentre(want) ? layered(want) : want));
  const known = new Set([...there, ...gone.map(keyOf)]);
  for (const [question, about] of [['leave_out', answers.leaveOut], ['website', answers.website]]) {
    for (const [key, { answer }] of about) if (!known.has(key)) listed.answersUnused.push({ sourceId: key.slice('osm:'.length), why: `${question}: ${answer}` });
  }
  return { desired: out, listed, counts };
};
