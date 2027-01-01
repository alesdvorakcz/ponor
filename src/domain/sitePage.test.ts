import type { DiveSite } from './types';
import type { SiteDetails } from './siteDetails';
import {
  DIVES_SHOWN,
  OWN_FIELD_ROWS,
  ROW_FIELDS,
  creditLines,
  diveSummaryShown,
  knownSources,
  listMark,
  markCards,
  ownRows,
  regionLineParts,
  sectionSources,
  showsAllDivesRow,
  showsQuietLine,
  variantsFor,
  withoutOwnRows,
} from './sitePage';
import { PLACE_FIELDS } from './suggestion';

const libertyVariants: SiteDetails['variants'] = [
  { field: 'min_depth_m', values: [{ value: 5, sources: [1, 3, 4, 6] }, { value: 9, sources: [2] }] },
  {
    field: 'max_depth_m',
    values: [
      { value: 28, sources: [6] },
      { value: 30, sources: [1, 3, 4] },
      { value: 35, sources: [2] },
    ],
  },
  { field: 'visibility_max_m', values: [{ value: 25, sources: [2] }, { value: 40, sources: [3] }] },
  { field: 'water_temp_min_c', values: [{ value: 23, sources: [2] }, { value: 27, sources: [3] }] },
  { field: 'water_temp_max_c', values: [{ value: 28, sources: [2] }, { value: 29, sources: [3] }] },
];

const details = (over: Partial<SiteDetails> = {}): SiteDetails => ({
  siteId: 's1',
  history: null,
  highlights: [],
  hazards: [],
  conditions: {
    visibilityMinM: 10,
    visibilityMaxM: 25,
    current: null,
    bestMonths: [],
    waterTempMinC: 23,
    waterTempMaxC: 28,
  },
  variants: libertyVariants,
  sourceLevel: null,
  noticeText: null,
  fieldSources: {},
  sources: [],
  researchedAt: null,
  researchVersion: null,
  updatedAt: null,
  ...over,
});

const site = (over: Partial<DiveSite> = {}) => ({ research: null, notice: null, ...over }) as DiveSite;

describe('variantsFor', () => {
  it('spreads visibility over every figure any source gives', () => {
    expect(variantsFor('visibility', details(), { min: 10, max: 25 })).toEqual({ kind: 'spread', low: 10, high: 40 });
  });

  it('spreads water temperature', () => {
    expect(variantsFor('water', details(), { min: 23, max: 28 })).toEqual({ kind: 'spread', low: 23, high: 29 });
  });

  it('gives each disputed end of the site depth its own span', () => {
    expect(variantsFor('siteDepth', details(), { min: 5, max: 30 })).toEqual({
      kind: 'ends',
      shallow: [5, 9],
      deep: [28, 35],
    });
  });

  it('gives an undisputed depth end as its one shown figure', () => {
    const d = details({ variants: libertyVariants.filter((v) => v.field === 'max_depth_m') });
    expect(variantsFor('siteDepth', d, { min: 5, max: 30 })).toEqual({ kind: 'ends', shallow: 5, deep: [28, 35] });
  });

  it('lists a disputed single value in stored order', () => {
    const d = details({
      variants: [{ field: 'current', values: [{ value: 'mild', sources: [1] }, { value: 'strong', sources: [2] }] }],
    });
    expect(variantsFor('current', d, null)).toEqual({ kind: 'list', values: ['mild', 'strong'] });
  });

  it('lists a disputed wreck year and water body', () => {
    const d = details({
      variants: [
        { field: 'wreck_sunk_year', values: [{ value: 1944, sources: [1] }, { value: 1945, sources: [2] }] },
        { field: 'water_body', values: [{ value: 'lake', sources: [1] }, { value: 'quarry', sources: [2] }] },
      ],
    });
    expect(variantsFor('wreck', d, null)).toEqual({ kind: 'list', values: [1944, 1945] });
    expect(variantsFor('waterBody', d, null)).toEqual({ kind: 'list', values: ['lake', 'quarry'] });
  });

  it('is null when no field of the row is disputed', () => {
    const d = details({ variants: [] });
    for (const row of ['visibility', 'water', 'siteDepth', 'current', 'wreck', 'waterBody'] as const) {
      expect(variantsFor(row, d, { min: 1, max: 2 })).toBeNull();
    }
    expect(variantsFor('current', details(), null)).toBeNull();
  });
});

describe('sources', () => {
  const listed = new Set([1, 2, 3, 4, 5, 6]);

  it('unions the conditions rows of Liberty', () => {
    const fieldSources = {
      visibility_max_m: [2, 3],
      current: [2],
      water_temp_min_c: [3, 2],
      best_months: [2, 3],
      description: [1],
    };
    expect(sectionSources(fieldSources, ['visibility', 'current', 'water', 'bestMonths'], listed)).toEqual([2, 3]);
  });

  it('drops a number the list lacks, and is empty with nothing', () => {
    expect(sectionSources({ current: [2, 9] }, ['current'], listed)).toEqual([2]);
    expect(sectionSources({}, ['current'], listed)).toEqual([]);
    expect(sectionSources({ current: [9] }, ['current'], listed)).toEqual([]);
  });

  it('maps rows to research field names', () => {
    expect(ROW_FIELDS.suitableFor).toEqual(['suitable_for', 'difficulty_wording']);
    expect(ROW_FIELDS.siteDepth).toEqual(['min_depth_m', 'max_depth_m']);
  });

  it('knows the raised numbers of a text', () => {
    expect(knownSources([3, 9, 1, 3], listed)).toEqual([1, 3]);
    expect(knownSources([1], new Set())).toEqual([]);
  });
});

describe('regionLineParts', () => {
  const regions = new Map([['r1', { id: 'r1', name: 'Bali' }]]);

  it('names country and region', () => {
    expect(regionLineParts({ country: 'ID', regionId: 'r1' }, regions)).toEqual({
      country: 'ID',
      region: { id: 'r1', name: 'Bali' },
    });
  });

  it('falls back to the country alone', () => {
    expect(regionLineParts({ country: 'ID', regionId: null }, regions)).toEqual({ country: 'ID', region: null });
    expect(regionLineParts({ country: 'ID', regionId: 'zz' }, regions)).toEqual({ country: 'ID', region: null });
  });

  it('takes a region whose name is blank for none, as the directory does, so the line opens no filter', () => {
    for (const name of ['', '   ', '\n\t']) {
      const blank = new Map([['r2', { id: 'r2', name }]]);
      expect(regionLineParts({ country: 'ID', regionId: 'r2' }, blank)).toEqual({ country: 'ID', region: null });
    }
    const padded = new Map([['r3', { id: 'r3', name: '  Bali ' }]]);
    expect(regionLineParts({ country: 'ID', regionId: 'r3' }, padded)).toEqual({ country: 'ID', region: { id: 'r3', name: 'Bali' } });
  });
});

describe('markCards', () => {
  it('puts the notice first, then unclear', () => {
    expect(markCards(site({ notice: 'sensitive', research: 'unclear' }))).toEqual(['sensitive', 'unclear']);
  });
  it('shows a prohibited place with no research', () => {
    expect(markCards(site({ notice: 'prohibited' }))).toEqual(['prohibited']);
  });
  it('has none for a plain or verified place', () => {
    expect(markCards(site())).toEqual([]);
    expect(markCards(site({ research: 'verified' }))).toEqual([]);
  });
  // §6: a notice is a word stored and never checked, so a newer import's word reaches this build.
  it('draws no card for a notice word this build does not know', () => {
    expect(markCards(site({ notice: 'closed' as never }))).toEqual([]);
    expect(markCards(site({ notice: 'closed' as never, research: 'unclear' }))).toEqual(['unclear']);
  });
});

/**
 * **The one word a place's row says outside its page** (#93, strip 5): *diving prohibited* over
 * *unconfirmed* when both hold, since a ban is the stronger fact and a row has room for one; a
 * grave says nothing outside its page; a word this build does not know says nothing either.
 */
describe('listMark', () => {
  it('is unclear for a place research could not confirm', () => {
    expect(listMark(site({ research: 'unclear' }))).toBe('unclear');
  });
  it('is prohibited for a banned place, unclear or not', () => {
    expect(listMark(site({ notice: 'prohibited' }))).toBe('prohibited');
    expect(listMark(site({ notice: 'prohibited', research: 'unclear' }))).toBe('prohibited');
  });
  it('says nothing for a grave, a verified or plain place, or a word it does not know', () => {
    expect(listMark(site({ notice: 'sensitive' }))).toBeNull();
    expect(listMark(site({ notice: 'sensitive', research: 'unclear' }))).toBe('unclear');
    expect(listMark(site({ research: 'verified' }))).toBeNull();
    expect(listMark(site())).toBeNull();
    expect(listMark(site({ notice: 'closed' as never }))).toBeNull();
  });
  it('reads a place without the two columns, a centre, as unmarked', () => {
    expect(listMark({})).toBeNull();
  });
});

describe('creditLines', () => {
  it('lists researched, osm and saved in that order', () => {
    const d = details({ researchedAt: '2026-12-01T10:00:00Z', sources: [1, 2, 3].map((n) => ({ n }) as SiteDetails['sources'][number]) });
    expect(creditLines({ details: d, source: 'osm', offlineCopyAt: '2026-12-03T10:00:00Z' })).toEqual([
      { kind: 'researched', at: '2026-12-01T10:00:00Z', count: 3 },
      { kind: 'osm' },
      { kind: 'saved', at: '2026-12-03T10:00:00Z' },
    ]);
  });
  it('gives osm alone for a dive-links place without details', () => {
    expect(creditLines({ details: null, source: 'osm', offlineCopyAt: null })).toEqual([{ kind: 'osm' }]);
  });

  it.each(['submersion', 'wikidata', 'fknms'] as const)('credits %s for a place it gave (#236)', (source) => {
    expect(creditLines({ details: null, source, offlineCopyAt: null })).toEqual([{ kind: source }]);
  });

  it('credits nobody for a position a web page prints, which is among the sources, nor for a word it does not know (#236)', () => {
    for (const source of ['page', 'something_new', 'toString']) {
      expect(creditLines({ details: null, source, offlineCopyAt: null })).toEqual([]);
    }
  });
  it('gives none for a diver\'s site', () => {
    expect(creditLines({ details: null, source: null, offlineCopyAt: null })).toEqual([]);
  });
  it('says where a centre’s list of sites is from, before whose its place is (#196)', () => {
    expect(creditLines({ details: null, source: 'osm', offlineCopyAt: null, listsSites: true })).toEqual([{ kind: 'centreSites' }, { kind: 'osm' }]);
    expect(creditLines({ details: null, source: null, offlineCopyAt: null, listsSites: true })).toEqual([{ kind: 'centreSites' }]);
    expect(creditLines({ details: null, source: 'osm', offlineCopyAt: null, listsSites: false })).toEqual([{ kind: 'osm' }]);
  });
  it('gives no researched line for details never researched', () => {
    expect(creditLines({ details: details(), source: null, offlineCopyAt: null })).toEqual([]);
  });
});

describe('showsQuietLine', () => {
  it('is false for an unclear place with no copy', () => {
    expect(showsQuietLine(site({ research: 'unclear' }), { kind: 'unavailable' })).toBe(false);
  });
  it('is true for a verified place when unavailable', () => {
    expect(showsQuietLine(site({ research: 'verified' }), { kind: 'unavailable' })).toBe(true);
    expect(showsQuietLine(site({ notice: 'prohibited' }), { kind: 'unavailable' })).toBe(true);
  });
  it('is false while loading or with a document', () => {
    expect(showsQuietLine(site({ research: 'verified' }), { kind: 'loading' })).toBe(false);
    expect(showsQuietLine(site({ research: 'verified' }), { kind: 'fresh', details: details() })).toBe(false);
  });
});

describe('dives here', () => {
  it('hides the summary at no dives', () => {
    expect(diveSummaryShown(0)).toBe(false);
    expect(diveSummaryShown(1)).toBe(true);
  });
  it('offers all dives from the third on', () => {
    expect(DIVES_SHOWN).toBe(2);
    expect(showsAllDivesRow(2)).toBe(false);
    expect(showsAllDivesRow(3)).toBe(true);
  });
});

// #55, strip 3b's pick A: research describes the public value, so a field that is the diver's carries
// none of its marks — and this module is the one reader of which rows those are.
describe('the diver’s own fields and research’s marks', () => {
  it('names a row for every research-bearing field of a site, and only site fields', () => {
    expect(OWN_FIELD_ROWS).toEqual({
      site_types: 'siteTypes',
      water_body: 'waterBody',
      entry: 'entry',
      suitable_for: 'suitableFor',
      max_depth_m: 'siteDepth',
      wreck_sunk_year: 'wreck',
      alt_names: 'altNames',
      description: 'description',
    });
    const siteWires = PLACE_FIELDS.site.map(([wire]) => wire);
    for (const wire of Object.keys(OWN_FIELD_ROWS)) expect(siteWires).toContain(wire);
  });

  it('keeps every row when nothing is the diver’s', () => {
    const rows = ['siteTypes', 'waterBody', 'entry', 'suitableFor', 'siteDepth', 'wreck', 'altNames'] as const;
    expect(withoutOwnRows(rows, new Set())).toEqual([...rows]);
  });

  it('drops the rows a field of the diver’s stands on, and keeps the rest in their order', () => {
    expect(withoutOwnRows(['siteTypes', 'entry', 'suitableFor', 'siteDepth'], new Set(['entry', 'max_depth_m']))).toEqual([
      'siteTypes',
      'suitableFor',
    ]);
  });

  it('drops the wreck row for the diver’s year, and keeps it for their name alone, which research does not describe', () => {
    expect(withoutOwnRows(['wreck', 'altNames'], new Set(['wreck_sunk_year']))).toEqual(['altNames']);
    expect(withoutOwnRows(['wreck', 'altNames'], new Set(['wreck_name']))).toEqual(['wreck', 'altNames']);
    expect(ROW_FIELDS.wreck).toEqual(['wreck_sunk_year']);
  });

  it('keeps every row for fields research does not describe, the position and a word this build does not know', () => {
    const rows = ['siteTypes', 'siteDepth', 'visibility', 'current'] as const;
    expect(withoutOwnRows(rows, new Set(['name', 'country', 'position', 'altitude_m', 'salinity', 'wreck_name', 'future_field']))).toEqual([
      ...rows,
    ]);
  });

  it('says which of the page’s places are the diver’s, the description among them', () => {
    expect([...ownRows(new Set(['description', 'suitable_for', 'name', 'position']))].sort()).toEqual([
      'description',
      'suitableFor',
    ]);
    expect(ownRows(new Set()).size).toBe(0);
  });

  it('feeds a section’s Sources line without the rows that are the diver’s', () => {
    const fieldSources = { entry: [2, 3], max_depth_m: [1, 4], site_types: [5] };
    const shown = ['siteTypes', 'entry', 'siteDepth'] as const;
    const listed = new Set([1, 2, 3, 4, 5]);
    expect(sectionSources(fieldSources, shown, listed)).toEqual([1, 2, 3, 4, 5]);
    expect(sectionSources(fieldSources, withoutOwnRows(shown, new Set(['max_depth_m', 'entry'])), listed)).toEqual([5]);
  });
});
