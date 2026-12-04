import { parseSiteDetails } from './siteDetails';

/** The document `site_details` returns (file 9), as the spec draws it. */
const DOCUMENT = {
  site_id: 'site-thistlegorm',
  history: { text: 'Bombed at anchor in 1941.', sources: [1, 2] },
  highlights: [{ text: 'Holds still loaded with trucks', sources: [2] }],
  hazards: [{ text: 'Strong, variable current', sources: [2, 4] }],
  conditions: {
    visibility_min_m: 15,
    visibility_max_m: 25,
    current: 'variable',
    best_months: [],
    water_temp_min_c: 22,
    water_temp_max_c: 28,
  },
  variants: [{ field: 'max_depth_m', values: [{ value: 30, sources: [1, 4] }, { value: 33, sources: [6] }] }],
  source_level: { text: 'Advanced', sources: [4] },
  notice_text: null,
  field_sources: { description: [1, 2], current: [3] },
  sources: [
    { n: 1, kind: 'wikipedia', url: 'https://example.test/a', title: 'A', publisher: 'Wikipedia', read_at: '2026-11-30' },
    { n: 7, kind: 'diver', url: null, title: null, publisher: null, read_at: '2027-03-01' },
  ],
  researched_at: '2026-11-30T10:00:00.000Z',
  research_version: 1,
  updated_at: '2026-12-01T10:00:00.000Z',
};

describe('a site\'s researched detail, as the phone reads it (#91)', () => {
  it('parses the document site_details returns', () => {
    expect(parseSiteDetails(DOCUMENT)).toEqual({
      siteId: 'site-thistlegorm',
      history: { text: 'Bombed at anchor in 1941.', sources: [1, 2] },
      highlights: [{ text: 'Holds still loaded with trucks', sources: [2] }],
      hazards: [{ text: 'Strong, variable current', sources: [2, 4] }],
      conditions: {
        visibilityMinM: 15,
        visibilityMaxM: 25,
        current: 'variable',
        bestMonths: [],
        waterTempMinC: 22,
        waterTempMaxC: 28,
      },
      variants: [{ field: 'max_depth_m', values: [{ value: 30, sources: [1, 4] }, { value: 33, sources: [6] }] }],
      sourceLevel: { text: 'Advanced', sources: [4] },
      noticeText: null,
      fieldSources: { description: [1, 2], current: [3] },
      sources: [
        { n: 1, kind: 'wikipedia', url: 'https://example.test/a', title: 'A', publisher: 'Wikipedia', readAt: '2026-11-30' },
        { n: 7, kind: 'diver', url: null, title: null, publisher: null, readAt: '2027-03-01' },
      ],
      researchedAt: '2026-11-30T10:00:00.000Z',
      researchVersion: 1,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('parses what it understands and skips the rest', () => {
    // A newer server, or a broken import: every well-formed item is kept, each malformed one is
    // skipped on its own, and nothing throws — a page must never crash on another build's data (#65).
    const parsed = parseSiteDetails({
      ...DOCUMENT,
      species: ['grouper'],
      highlights: ['x', { text: '  ', sources: [1] }, { text: 'Locomotives on the seabed', sources: [1, '2', 2.5, -1, 3] }, null],
      hazards: 'not a list',
      conditions: { ...DOCUMENT.conditions, best_months: [0, 3, 13, 4.5, '6', 12], current: 7, visibility_min_m: 'far' },
      variants: [
        { field: 'wreck_sunk_year', values: [{ value: 1941, sources: [1] }, { value: true, sources: [2] }, { value: 'about 1941' }] },
        { values: [{ value: 3, sources: [1] }] },
        { field: 'min_depth_m', values: [] },
      ],
      sources: [{ n: 1, kind: 'podcast', url: 'https://example.test/p' }, { n: 'two', kind: 'article' }, { kind: 'article' }],
      source_level: 'Advanced',
      research_version: 1.5,
    });

    expect(parsed?.highlights).toEqual([{ text: 'Locomotives on the seabed', sources: [1, 3] }]);
    expect(parsed?.hazards).toEqual([]);
    expect(parsed?.conditions.bestMonths).toEqual([3, 12]);
    expect(parsed?.conditions.current).toBeNull();
    expect(parsed?.conditions.visibilityMinM).toBeNull();
    expect(parsed?.conditions.visibilityMaxM).toBe(25);
    expect(parsed?.variants).toEqual([
      { field: 'wreck_sunk_year', values: [{ value: 1941, sources: [1] }, { value: 'about 1941', sources: [] }] },
    ]);
    // A word this build does not know is kept as the word (§10's store-and-flag).
    expect(parsed?.sources).toEqual([
      { n: 1, kind: 'podcast', url: 'https://example.test/p', title: null, publisher: null, readAt: null },
    ]);
    expect(parsed?.sourceLevel).toBeNull();
    expect(parsed?.researchVersion).toBeNull();
    expect(parsed).not.toHaveProperty('species');
  });

  it('answers null for anything but an object with a site_id', () => {
    expect(parseSiteDetails(null)).toBeNull();
    expect(parseSiteDetails('{}')).toBeNull();
    expect(parseSiteDetails([DOCUMENT])).toBeNull();
    expect(parseSiteDetails({ ...DOCUMENT, site_id: '' })).toBeNull();
    expect(parseSiteDetails({ ...DOCUMENT, site_id: 12 })).toBeNull();
  });

  it('reads a document with nothing but its site as an empty page, not a broken one', () => {
    expect(parseSiteDetails({ site_id: 's' })).toEqual({
      siteId: 's',
      history: null,
      highlights: [],
      hazards: [],
      conditions: {
        visibilityMinM: null,
        visibilityMaxM: null,
        current: null,
        bestMonths: [],
        waterTempMinC: null,
        waterTempMaxC: null,
      },
      variants: [],
      sourceLevel: null,
      noticeText: null,
      fieldSources: {},
      sources: [],
      researchedAt: null,
      researchVersion: null,
      updatedAt: null,
    });
  });

  describe('field_sources', () => {
    const fieldSourcesOf = (field_sources?: unknown) =>
      parseSiteDetails({ site_id: 's', ...(field_sources === undefined ? {} : { field_sources }) })?.fieldSources;

    it('reads each field with the numbers of its sources', () => {
      expect(fieldSourcesOf({ description: [1, 2], current: [3] })).toEqual({ description: [1, 2], current: [3] });
    });

    it('reads absent, an array or a string as none', () => {
      expect(fieldSourcesOf()).toEqual({});
      expect(fieldSourcesOf(null)).toEqual({});
      expect(fieldSourcesOf([1, 2])).toEqual({});
      expect(fieldSourcesOf('current')).toEqual({});
    });

    it('keeps only the source numbers that are positive integers', () => {
      expect(fieldSourcesOf({ current: [3, 'x', 0, 2.5, 4] })).toEqual({ current: [3, 4] });
    });

    it('drops a field whose value is not a list, and a blank field name', () => {
      expect(fieldSourcesOf({ current: 'x', description: [1] })).toEqual({ description: [1] });
      expect(fieldSourcesOf({ '': [1], '  ': [2], current: [3] })).toEqual({ current: [3] });
    });
  });
});
