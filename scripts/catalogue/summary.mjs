// What the catalogue scripts print (#76 step 3): counts, then what a run declined and lists for the
// owner — places by our id and their source key, never anything from the connection. Of the two
// disagreement lists, every item is filed as a suggestion (#54) but one marked held: plan.mjs holds its
// last value instead, so the next run lists it again.

const SHOWN = 20;

const itemText = (item) =>
  typeof item === 'string'
    ? item
    : [
        item.id,
        item.sourceId,
        item.field,
        item.newSourceId === undefined ? undefined : `→ ${item.newSourceId}`,
        // Quoted as JSON, so a name from the web cannot put control codes on the terminal.
        item.from === undefined ? undefined : `${JSON.stringify(item.from)} → ${JSON.stringify(item.to)}`,
        item.held ? '— held' : undefined,
        item.why === undefined ? undefined : `— ${item.why}`,
      ]
        .filter((part) => part !== undefined)
        .join(' ');

/** One titled list: at most `shown` lines, then how many more. Empty when there is nothing in it. */
export const formatList = (title, items, shown = SHOWN) => {
  if (items.length === 0) return '';
  const lines = items.slice(0, shown).map((item) => `    ${itemText(item)}`);
  if (items.length > shown) lines.push(`    … and ${items.length - shown} more`);
  return [`  ${title} (${items.length}):`, ...lines].join('\n');
};

const LISTS = [
  ['keptCorrections', 'kept corrections — changed since the last import, kept'],
  ['bothChanged', 'both changed — ours kept; the source’s value filed as a suggestion'],
  ['osmUnderResearch', 'OSM changed under a value research set — kept; OSM’s value filed as a suggestion'],
  ['hiddenByResearch', 'hidden — research found no dive site here'],
  ['leftOut', 'left out on the owner’s word — not imported, or hidden'],
  ['renamedByResearch', 'name corrected by research — OpenStreetMap’s stays as another name'],
  ['regionByResearch', 'region from research, not from the position'],
  ['vanished', 'gone from OpenStreetMap — left as they are, for the admin'],
  ['likelyRekeyed', 'likely the same place under a new OSM key — the new one was added; merge them'],
  ['tombstoned', 'deleted by someone since the last import — left as they are'],
  ['merged', 'merged into another place since the last import — left as they are'],
  ['kindChanged', 'retagged between site and centre in OpenStreetMap — left as they are'],
  ['missingPlace', 'provenance without its place — left as they are'],
  ['diverDiffers', 'research says something else of a place a diver added — the place’s value kept'],
  ['diverNo', 'research found no dive site where a diver added one — left as it is, for the admin'],
  ['diverSkipped', 'research of a place a diver added that cannot take it — left out'],
  ['joined', 'one place from two sources — under one id from now on; a *no* before the write keeps them apart', Infinity],
  ['mergedByOwner', 'one place by the owner’s word — the first is merged into the second, and no run takes it back; a *no* before the write keeps them apart', Infinity],
  ['twinLeftOut', 'not imported — one with another place by the owner’s word'],
  ['banAside', 'only the research of the other one says that diving is prohibited there — not shown on the place'],
  ['idTaken', 'not imported — the id is taken by another place'],
  ['waitingSamePlace', 'the same place or two? — the new one waits for the owner’s answer (answer.mjs same_place)', Infinity],
  ['samePlaceTwice', 'one place, and two in the catalogue — merge them'],
  ['waitingUnclear', 'places of other sources not imported — research has not verified them'],
  ['leftTheList', 'gone from the list of other sources — left as they are'],
  ['linksPrinted', 'positions a dive centre prints that may be one of our sites, or none — not linked', Infinity],
  ['linksNoSite', 'sites a dive centre goes to that the catalogue has not — not linked'],
  ['answersUnused', 'answers that changed nothing — the place is not in the sources any more, or for the reason given'],
  ['skippedNo', 'not imported — research found no dive site here'],
  ['skippedWreck', 'charted wrecks not imported — research has not verified them'],
];

const counts = (table, c) => `${table}: ${c.inserted} new, ${c.updated} updated, ${c.unchanged} unchanged`;

/**
 * The import's report. `built` is buildDesired's answer; `write` says whether the plan was written.
 */
export const formatSummary = ({ plan, regionPlan, built, researchFiles, osmAsOf, write }) => {
  const sites = built.desired.filter((want) => want.table === 'dive_sites').length;
  const centres = built.desired.length - sites;
  const { divers } = plan.counts;
  const lines = [
    `OpenStreetMap${osmAsOf ? ` (data as of ${osmAsOf})` : ''}: ${sites} sites and wreck candidates, ${centres} centres; left out ${built.skipped.unnamed} unnamed, ${built.skipped.noPosition} without a position`,
    ...(built.others?.length > 0 ? [`Other sources: ${built.others.length} sites`] : []),
    `Places without a country: ${built.noCountry} (in open water, or no border near)`,
    `Imported sites without a region: ${plan.counts.noRegion}`,
    `Research results read: ${researchFiles}${built.researchWithoutSite.length ? ` (${built.researchWithoutSite.length} with no OSM site to go to)` : ''}`,
    counts('dive_sites', plan.counts.dive_sites),
    counts('dive_centers', plan.counts.dive_centers),
    ...(built.centres?.read > 0
      ? [
          `Dive centres researched: ${built.centres.read}, ${built.centres.proven} with a website proven their own; ${built.centres.filled} fields filled from them`,
          `Sites dive centres go to: ${built.centres.links} links, ${plan.links.upserts.length} to write, ${plan.links.deletes.length} to take back`,
        ]
      : []),
    ...(divers.filled + divers.unchanged + divers.inReview > 0
      ? [`Researched places divers added: ${divers.filled} filled in, ${divers.unchanged} unchanged, ${divers.inReview} in review`]
      : []),
    `Research layers to write: ${plan.layers.length} sites · provenance rows: ${plan.provenance.length}`,
    ...(plan.merges?.length > 0 ? [`Places to merge on the owner’s word: ${plan.merges.length}`] : []),
    ...(plan.marks.length > 0 ? [`Research first marks answered: ${plan.marks.length}`] : []),
    `Suggestions to file in the review queue: ${plan.suggestions.length}`,
    `Regions: ${regionPlan.upserts.length} to add or change, ${regionPlan.retire.length} to retire${
      regionPlan.stillReferenced.length ? `, ${regionPlan.stillReferenced.length} gone from the file but still used` : ''
    }`,
  ];
  const lists = [
    ...LISTS.map(([key, title, shown]) => formatList(title, plan.listed[key] ?? [], shown)),
    formatList('research results with no OSM site', built.researchWithoutSite),
    formatList('regions gone from regions.json but still used', regionPlan.stillReferenced),
  ].filter(Boolean);
  if (lists.length > 0) lines.push('Listed:', ...lists);
  if (!write) lines.push('Dry run — nothing written. Run again with --write to apply.');
  return lines.join('\n');
};

/**
 * An error as one line that repeats nothing the connection was told. Before a connection exists, for
 * any authorisation error (SQLSTATE class 28), and for a connection lost mid-run, only the code: those
 * messages name the user or the host, and on Supabase the user carries the project's ref. A database
 * error (it has a severity) gives its code and message; an error of the run's own — a refusal, a
 * guard — gives its message, and is not blamed on the database.
 */
export const describeError = (error, { connected }) => {
  const code = error?.code ? ` (${error.code})` : '';
  if (!connected) return `Could not connect to the database${code}.`;
  if (typeof error?.code === 'string' && error.code.startsWith('28')) return `The database refused the scripts' role${code}.`;
  if (error?.severity !== undefined) return `The database stopped the run${code}: ${error.message}`;
  if (error?.code !== undefined) return `The connection failed during the run${code}.`;
  return `The run stopped: ${error?.message ?? error}`;
};
