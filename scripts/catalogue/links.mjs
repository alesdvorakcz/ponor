// Which sites a dive centre goes to (#196, #236), from the research of the centres and the places they name.
//
// A LINK NEEDS ALL OF IT: the centre's page says that it goes there, not on a trip abroad; the website is proven
// the centre's own (centres.mjs); the site has a position, because somebody placed it (`places/`, places.mjs) or
// the page prints one next door to a site of that very name; and both are in the catalogue for all to see.
//
// WHOSE LINK IT IS. A link a person made or took away (`origin` `person`) is never touched. One of research's says
// in its evidence which centres' results it is from, as two centres can have been merged into one: a link goes only
// when each of them was read and none gives it any more, so a result taken out to be made again takes nothing. A
// website the owner refused is as good as read.
import { folded } from '../research/names.mjs';
import { isProven, sameWebsite } from './centres.mjs';
import { NOT_A_SOURCE, sameValue } from './fields.mjs';
import { matchPlaces } from './same-place.mjs';

const isShown = (place) => place !== undefined && place.approved !== false && (place.deleted_at ?? null) === null && ['active', 'hidden'].includes(place.values.status);

/**
 * The catalogue as it will be once `plan` is written: `placeOf` a research key, the place it was filed for; `idOf`,
 * the place that is by now, merges followed, or null when there is none to see; `isActive` whether a place is shown; `sites`, every active one by
 * its names and position. `leftOut` are the sites that are another place by the owner's word, with that place's
 * id or key (one-place.mjs).
 */
export const catalogueAfter = (state, plan, leftOut = new Map()) => {
  const places = new Map([...state.places]);
  for (const { id, table, values } of plan.inserts) places.set(id, { table, values, merged_into: null, deleted_at: null });
  for (const { id, values } of plan.updates) places.set(id, { ...places.get(id), values });

  const keys = new Map();
  const forgotten = new Set(plan.forgets);
  const rows = [...[...state.provenance.values()].filter((row) => !forgotten.has(`${row.source}:${row.source_id}`)), ...plan.provenance];
  // An element drawn anew leaves the key its research is filed under, or that its line's row remembers (beside.mjs);
  // one of that key that is there now goes first.
  for (const row of rows) for (const key of row.last_values?.drawn_from ?? []) keys.set(`${row.place_table} osm:${key}`, row.place_id);
  for (const row of rows.filter(({ source }) => source === 'research')) keys.set(`${row.place_table} osm:${row.source_id}`, row.place_id);
  for (const row of rows.filter(({ source }) => !NOT_A_SOURCE.includes(source))) {
    if (row.source === 'osm') keys.set(`${row.place_table} osm:${row.source_id}`, row.place_id);
    else if (row.last_values.our_id) keys.set(`${row.place_table} site:${row.last_values.our_id}`, row.place_id);
  }
  for (const [key, stays] of leftOut) keys.set(`dive_sites ${key}`, keys.get(`dive_sites ${stays}`) ?? stays);

  const placeOf = (key, table) => keys.get(`${table} ${key}`) ?? (key.startsWith('site:') ? key.slice('site:'.length) : undefined);
  const idOf = (key, table) => {
    let id = placeOf(key, table);
    const seen = new Set();
    while (places.get(id)?.merged_into && !seen.has(id)) {
      seen.add(id);
      id = places.get(id).merged_into;
    }
    const place = places.get(id);
    return place?.table === table && isShown(place) ? id : null;
  };
  return {
    placeOf,
    idOf,
    isActive: (id) => places.get(id)?.values.status === 'active',
    noticeOf: (id) => places.get(id)?.values.notice ?? null,
    sites: [...places]
      .filter(([, place]) => place.table === 'dive_sites' && isShown(place) && place.values.status === 'active' && place.values.location)
      .map(([id, { values }]) => ({ key: id, names: [values.name, ...(values.alt_names ?? [])].filter(Boolean), location: values.location })),
  };
};

/**
 * @param centres the centres' results · places research's places · answers the owner's (`readAnswers`)
 * @param catalogue what `catalogueAfter` gives
 * Returns `links`, centre → site → its evidence; `read`, the keys of the results it was made from; `refused`, the
 * website the owner refused of each centre whose result is not there; and `listed`: places whose site the
 * catalogue has not, and printed positions that prove no site.
 */
export const wantedLinks = ({ centres, places, answers, catalogue: { idOf, isActive, sites } }) => {
  const links = new Map();
  const read = new Set();
  const listed = { linksNoSite: [], linksPrinted: [] };
  const plain = (name) => folded(name).plain;
  const placeOf = new Map(places.flatMap((place) => place.named_by.filter(({ centre }) => centre).map(({ centre, name }) => [`${centre} ${plain(name)}`, place])));

  const refused = new Map([...answers.website].filter(([key, { answer }]) => answer === 'no' && !centres.some((result) => result.key === key)).map(([key, { url }]) => [key, url]));

  for (const result of [...centres].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const centerId = idOf(result.key, 'dive_centers');
    if (centerId === null) continue;
    read.add(result.key);
    if (!isActive(centerId) || answers.leaveOut.get(result.key)?.answer === 'yes' || !isProven(result, answers.website.get(result.key))) continue;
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
        const others = new Set((place?.not ?? []).map(({ key }) => idOf(key, 'dive_sites')));
        const { joined, asks } = matchPlaces(printed, sites.filter(({ key }) => !others.has(key)), { samePlace: new Map() });
        siteId = joined.get('site:printed')?.key ?? null;
        listed.linksPrinted.push(...asks.map(({ key, metres, because }) => ({ sourceId, newSourceId: key, why: `${because}, ${Math.round(metres)} m` })));
        if (siteId === null && asks.length === 0) listed.linksPrinted.push({ sourceId, why: `no site of ours near ${JSON.stringify(site.name)}` });
      }
      if (siteId === null) continue;
      const given = links.get(centerId)?.get(siteId);
      if (given !== undefined) {
        if (!given.centres.includes(result.key)) given.centres.push(result.key);
        continue;
      }
      const evidence = { centres: [result.key], name: site.name, quote: site.quote, url: site.url, read_at: result.researched_at.slice(0, 10), place: place?.id ?? null };
      links.set(centerId, (links.get(centerId) ?? new Map()).set(siteId, evidence));
    }
  }
  return { links, read, refused, listed };
};

/** What to write so that the links are the wanted ones; `centers` are those whose list has to be made again. */
export const planLinks = ({ links, read, refused = new Map() }, stored) => {
  const held = new Map(stored.map((row) => [`${row.center_id} ${row.site_id}`, row]));
  const upserts = [];
  /** The centres whose results gave a link and are not there to say otherwise. */
  const unheard = ({ evidence }) => (evidence.centres ?? []).filter((key) => !read.has(key) && !(refused.has(key) && sameWebsite(refused.get(key), evidence.url)));
  for (const [centerId, sites] of links) {
    for (const [siteId, wanted] of sites) {
      const row = held.get(`${centerId} ${siteId}`);
      const evidence = row?.origin === 'research' ? { ...wanted, centres: [...new Set([...wanted.centres, ...unheard(row)])].sort() } : wanted;
      if (row === undefined || (row.origin === 'research' && !sameValue(row.evidence, evidence))) upserts.push({ center_id: centerId, site_id: siteId, evidence });
    }
  }
  const deletes = stored
    .filter((row) => row.origin === 'research' && !links.get(row.center_id)?.has(row.site_id))
    // A row that does not say whose it is was not written here: nothing can say that it is over.
    .filter((row) => row.evidence.centres?.length > 0 && unheard(row).length === 0)
    .map(({ center_id, site_id }) => ({ center_id, site_id }));
  return { upserts, deletes, centers: [...new Set([...upserts, ...deletes].map((row) => row.center_id))] };
};
