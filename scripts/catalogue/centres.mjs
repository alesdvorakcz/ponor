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
// owner said so. An answer is about one website, whichever page of it is given. When a later pass finds another,
// it is asked about again.
//
// Research's word is a provenance row of its own (`centre_research`), for an element can turn from a site into a
// centre. Beside its fields it remembers `read_on`, the website they are from, so that the owner's no to it is
// heard while the result is out. The owner's row (`owner`) holds what they decided of a centre: `website`, their yes
// to one that replaces a dead one, which stands until they take it back or that one is found dead as well, and
// `status`, that the centre does not belong in the catalogue.
import { proofOf } from '../research/centre-review.mjs';
import { centreSchemaErrors } from '../research/centre-check.mjs';
import { urlKey } from '../research/centre-values.mjs';
import { websitesIn } from '../research/centre-queue.mjs';
import { loadDomainLists, tenantOf } from '../research/domains.mjs';
import { CAPS } from './caps.mjs';
import { isOver, keyOf } from './beside.mjs';
import { countryAt } from './country.mjs';
import { CENTRE_FOUND, NOT_A_SOURCE, SET_FIELDS } from './fields.mjs';
import { readFolder } from './research.mjs';

const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);
const isSet = (field) => SET_FIELDS.includes(field);

/** Every centre's result in `dir`, each checked against the schema; one bad file stops the run. */
export const readCentreResults = (dir) => readFolder(dir, (result) => centreSchemaErrors(result)[0] ?? null);

const published = (result, field) => result.facts.filter((fact) => fact.field === field && fact.published).map(({ value }) => value);

const { shared } = loadDomainLists();
/** Whether two addresses are of one website: a page of it is as good as its front page. */
export const sameWebsite = (a, b) => tenantOf(a, shared) === tenantOf(b, shared);

/** Whether the owner's answer is about a website this result gives. */
const isAbout = (result, answer) => published(result, 'website').some((url) => sameWebsite(url, answer.url));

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

/** The websites a result found dead. */
const deadIn = (result) => (result?.signs ?? []).filter(({ kind, evidence_check: check }) => kind === 'dead_website' && check === 'found').map(({ url }) => url);

/**
 * OpenStreetMap's centres (`desired`, of them only the centres are touched) with what research found and the
 * owner decided of each, and those the catalogue has and OpenStreetMap no longer does, where there is a word
 * about one. A result that is not there was taken out to be made again, and leaves both as they are.
 */
export const withCentres = (desired, { results, answers, state }) => {
  const resultOf = new Map(results.map((result) => [result.key, result]));
  const rowsOf = (source) => new Map([...state.provenance.values()].filter((row) => row.source === source).map((row) => [row.place_id, row.last_values]));
  const [foundIn, saidOf] = [rowsOf('centre_research'), rowsOf('owner')];
  const isCentre = ({ table }) => table === 'dive_centers';

  const there = new Set(desired.filter(isCentre).map(keyOf));
  const gone = [...state.provenance.values()]
    .filter(({ source, place_table: table, source_id: sourceId }) => source === 'osm' && table === 'dive_centers' && !there.has(`osm:${sourceId}`))
    .filter(({ place_id: id }) => state.places.has(id) && !isOver(state.places.get(id)))
    .map(({ source_id: sourceId, last_values: last }) => {
      // The country of its own pin: the one it was last given is that of where a person had moved it.
      const country = last.location ? countryAt(last.location.latitude, last.location.longitude) : (last.country ?? null);
      return { table: 'dive_centers', sourceId, kind: 'centre', osm: { ...last, country }, research: null, result: null, gone: true };
    })
    .filter((want) => [resultOf, answers.leaveOut, answers.website].some((about) => about.has(keyOf(want))));

  const listed = { answersUnused: [] };
  const counts = { read: 0, proven: 0, filled: 0 };
  const layered = (want) => {
    const key = keyOf(want);
    const placeId = state.provenance.get(key)?.place_id;
    const result = resultOf.get(key);
    const [leaveOut, website] = [answers.leaveOut.get(key), answers.website.get(key)];
    const before = foundIn.get(placeId);
    const facts = result === undefined ? null : centreFacts(result, website);
    const isRefused = result === undefined && website?.answer === 'no' && before?.read_on !== undefined && sameWebsite(before.read_on, website.url);
    const found = result === undefined && !isRefused ? null : fillCentre(want.osm, facts, before);
    const readOn = result === undefined ? undefined : published(result, 'website')[0];
    const research = found === null || readOn === undefined || Object.keys(found).length === 0 ? found : { ...found, read_on: readOn };
    if (result !== undefined) counts.read += 1;
    if (facts !== null) counts.proven += 1;
    counts.filled += Object.keys(found ?? {}).filter((field) => !isSet(field)).length;

    const unused = (why) => listed.answersUnused.push({ sourceId: want.sourceId, why: `website: ${website.answer}, but ${why}` });
    const isUnheard = website !== undefined && result !== undefined && !isAbout(result, website);
    if (isUnheard) unused('its research has another website, or none');

    const said = saidOf.get(placeId) ?? {};
    /** The website the owner gave it: their yes to one that replaces a dead one, and never one a mapper put there since. */
    const ownWebsite = () => {
      if (website === undefined) return said.website;
      if (website.answer === 'no') return undefined;
      const dead = deadIn(result);
      if (dead.some((url) => sameWebsite(url, website.url))) return undefined;
      if (said.website) return isUnheard ? said.website : website.url;
      if (result === undefined || isUnheard || !want.osm.website) return undefined;
      const held = websitesIn(want.osm.website);
      if (held.some((url) => dead.some((one) => urlKey(one) === urlKey(url)))) return website.url;
      if (dead.length > 0 && !held.some((url) => sameWebsite(url, website.url))) unused('OpenStreetMap has another one by now, which nobody found dead');
      return undefined;
    };
    const owner = { status: leaveOut === undefined ? said.status : leaveOut.answer === 'yes' ? 'hidden' : undefined, website: ownWebsite() };
    const word = Object.fromEntries(Object.entries(owner).filter(([, value]) => !isEmpty(value)));
    return { ...want, research, owner: Object.keys(word).length === 0 ? null : word };
  };

  const out = [...desired, ...gone].map((want) => (isCentre(want) ? layered(want) : want));
  const known = new Set([...there, ...gone.map(keyOf)]);
  // Whether a site belongs is asked by the same word, and beside.mjs has heard it, unless the place is over.
  const siteRows = [...state.provenance.values()].filter(({ source, place_table: table }) => table === 'dive_sites' && !NOT_A_SOURCE.includes(source));
  const over = new Set();
  const sites = new Set(desired.filter((want) => !isCentre(want)).flatMap((want) => [keyOf(want), ...(want.beneath ? [`site:${want.beneath.values.our_id}`] : [])]));
  for (const { source, source_id: sourceId, place_id: id, last_values: last } of siteRows) {
    const key = source === 'osm' ? `osm:${sourceId}` : `site:${last.our_id}`;
    (isOver(state.places.get(id)) ? over : sites).add(key);
  }
  for (const [question, about] of [['leave_out', answers.leaveOut], ['website', answers.website]]) {
    for (const [key, { answer }] of about) {
      const isSites = question === 'leave_out' && !over.has(key) && sites.has(key);
      if (known.has(key) || isSites) continue;
      const id = key.slice(key.indexOf(':') + 1);
      listed.answersUnused.push({ ...(key.startsWith('site:') ? { id } : { sourceId: id }), why: `${question}: ${answer}${over.has(key) ? ', but the place was merged into another, or deleted' : ''}` });
    }
  }
  return { desired: out, listed, counts };
};
