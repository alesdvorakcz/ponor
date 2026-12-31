// Which sites a dive centre goes to (#196, #236), from the research of the centres and the places they name.
//
// A LINK NEEDS ALL OF IT: the centre's page says that it goes there, not on a trip abroad; the website is proven
// the centre's own (centres.mjs); the site has a position, because somebody placed it (`places/`, places.mjs) or
// the page prints one next door to a site of that very name; and both are in the catalogue for all to see.
//
// WHOSE LINK IT IS. A link a person made or took away (`origin` `person`) is never touched. One of research's says
// in its evidence which centre's result it is from, since two centres can have been merged into one: a link goes
// only when that result was read and no longer gives it, so a result taken out to be made again takes nothing.
import { folded } from '../research/names.mjs';
import { isProven } from './centres.mjs';
import { NOT_A_SOURCE, sameValue } from './fields.mjs';
import { matchPlaces } from './same-place.mjs';

const isShown = (place) => place !== undefined && place.approved !== false && (place.deleted_at ?? null) === null && ['active', 'hidden'].includes(place.values.status);

/**
 * The catalogue as it will be once `plan` is written: `idOf` a research key, the place that is by now, merges
 * followed, or null when there is none to see; `isActive` whether a place is shown; `sites`, every active one by
 * its names and position.
 */
export const catalogueAfter = (state, plan) => {
  const places = new Map([...state.places]);
  for (const { id, table, values } of plan.inserts) places.set(id, { table, values, merged_into: null, deleted_at: null });
  for (const { id, values } of plan.updates) places.set(id, { ...places.get(id), values });

  const keys = new Map();
  const forgotten = new Set(plan.forgets);
  const rows = [...[...state.provenance.values()].filter((row) => !forgotten.has(`${row.source}:${row.source_id}`)), ...plan.provenance];
  // An element drawn anew leaves the key its research is filed under; one of that key that is there now goes first.
  for (const row of rows.filter(({ source }) => source === 'research')) keys.set(`${row.place_table} osm:${row.source_id}`, row.place_id);
  for (const row of rows.filter(({ source }) => !NOT_A_SOURCE.includes(source))) {
    if (row.source === 'osm') keys.set(`${row.place_table} osm:${row.source_id}`, row.place_id);
    else if (row.last_values.our_id) keys.set(`${row.place_table} site:${row.last_values.our_id}`, row.place_id);
  }

  const idOf = (key, table) => {
    let id = keys.get(`${table} ${key}`) ?? (key.startsWith('site:') ? key.slice('site:'.length) : undefined);
    const seen = new Set();
    while (places.get(id)?.merged_into && !seen.has(id)) {
      seen.add(id);
      id = places.get(id).merged_into;
    }
    const place = places.get(id);
    return place?.table === table && isShown(place) ? id : null;
  };
  return {
    idOf,
    isActive: (id) => places.get(id)?.values.status === 'active',
    sites: [...places]
      .filter(([, place]) => place.table === 'dive_sites' && isShown(place) && place.values.status === 'active' && place.values.location)
      .map(([id, { values }]) => ({ key: id, names: [values.name, ...(values.alt_names ?? [])].filter(Boolean), location: values.location })),
  };
};

/**
 * @param centres the centres' results · places research's places · answers the owner's (`readAnswers`)
 * @param catalogue what `catalogueAfter` gives
 * Returns `links`, centre → site → its evidence; `read`, the keys of the results it was made from; and `listed`:
 * places whose site the catalogue has not, and printed positions that prove no site.
 */
export const wantedLinks = ({ centres, places, answers, catalogue: { idOf, isActive, sites } }) => {
  const links = new Map();
  const read = new Set();
  const listed = { linksNoSite: [], linksPrinted: [] };
  const plain = (name) => folded(name).plain;
  const placeOf = new Map(places.flatMap((place) => place.named_by.filter(({ centre }) => centre).map(({ centre, name }) => [`${centre} ${plain(name)}`, place])));

  for (const result of [...centres].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const centerId = idOf(result.key, 'dive_centers');
    if (centerId === null) continue;
    read.add(result.key);
    if (!isActive(centerId) || !isProven(result, answers.website.get(result.key))) continue;
    const sourceId = result.key.slice('osm:'.length);
    for (const site of result.sites.filter((one) => one.published && one.goes_there && !one.abroad)) {
      const place = placeOf.get(`${result.key} ${plain(site.name)}`);
      let siteId = null;
      if (place?.status === 'linked') {
        siteId = idOf(place.link.key, 'dive_sites');
        if (siteId === null) listed.linksNoSite.push({ sourceId, newSourceId: place.link.key });
      } else if (site.coordinates !== null) {
        const { lat, lon } = site.coordinates;
        const printed = [{ key: 'site:printed', names: [site.name], location: { latitude: lat, longitude: lon } }];
        const { joined, asks } = matchPlaces(printed, sites, { samePlace: new Map() });
        siteId = joined.get('site:printed')?.key ?? null;
        listed.linksPrinted.push(...asks.map(({ key, metres, because }) => ({ sourceId, newSourceId: key, why: `${because}, ${Math.round(metres)} m` })));
      }
      if (siteId === null || links.get(centerId)?.has(siteId)) continue;
      const evidence = { centre: result.key, name: site.name, quote: site.quote, url: site.url, read_at: result.researched_at.slice(0, 10), place: place?.id ?? null };
      links.set(centerId, (links.get(centerId) ?? new Map()).set(siteId, evidence));
    }
  }
  return { links, read, listed };
};

/** What to write so that the links are the wanted ones; `centers` are those whose list has to be made again. */
export const planLinks = ({ links, read }, stored) => {
  const held = new Map(stored.map((row) => [`${row.center_id} ${row.site_id}`, row]));
  const upserts = [];
  for (const [centerId, sites] of links) {
    for (const [siteId, evidence] of sites) {
      const row = held.get(`${centerId} ${siteId}`);
      if (row === undefined || (row.origin === 'research' && !sameValue(row.evidence, evidence))) upserts.push({ center_id: centerId, site_id: siteId, evidence });
    }
  }
  const deletes = stored
    .filter((row) => row.origin === 'research' && read.has(row.evidence.centre) && !links.get(row.center_id)?.has(row.site_id))
    .map(({ center_id, site_id }) => ({ center_id, site_id }));
  return { upserts, deletes, centers: [...new Set([...upserts, ...deletes].map((row) => row.center_id))] };
};
