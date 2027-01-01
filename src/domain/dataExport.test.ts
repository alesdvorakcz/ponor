import type { DiveSample } from '../db/schema';
import { setActiveLanguage } from '../i18n';
import { csvExport, isOwnCatalogueRow, jsonExport, type ExportSource } from './dataExport';
import { dive } from './diveFixture';
import type { Certification, DiveCenter, DiveSite, GearItem, Tank } from './types';

/**
 * **Asserted against literal expected text, never against a reader of our own.**
 *
 * The trap this file exists to avoid is named in M3i's brief: *a test that exports and then
 * parses its own output is checking your parser against your writer, and they will agree about
 * a bug in both.* So the CSV cases below spell out the file — the whole header row, and whole
 * data rows, commas and empty positions included. A column that loses its value, or a header
 * that stops matching the cell beneath it, shows up as a diff of text a reviewer can read.
 *
 * The JSON cases assert a literal prefix and literal fragments for the same reason. `JSON.parse`
 * appears only where the question is genuinely about structure, and it is the platform's parser
 * rather than one written here, so it cannot agree with `JSON.stringify` about a mistake of
 * ours.
 *
 * **Every test restores English.** The decimal-mark case below puts the app into Czech, and the
 * i18next instance is a module global by design (src/i18n), so a suite that left it there would
 * leak into whichever file the worker picked up next.
 */
afterEach(() => {
  setActiveLanguage('en');
});

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: null, sizeBasis: null, material: null,
  configuration: null,
  sizeL: null,
  workingBar: null,
  o2Pct: null,
  hePct: null,
  startBar: null,
  endBar: null,
  ...over,
});

const source = (over: Partial<ExportSource> = {}): ExportSource => ({
  dives: [],
  diveSamples: [],
  certifications: [],
  gearItems: [],
  diveSites: [],
  diveCenters: [],
  placeVersions: [],
  divesBefore: 0,
  exportedAt: '2026-09-06T08:30:00.000Z',
  exportedOn: '2026-09-06',
  ...over,
});

/**
 * The header row a metric diver's file starts with, spelled out. Forty-two columns: §6's
 * clusters in order, then one cylinder block.
 *
 * It is written here rather than derived from the module, which is the whole point — a header
 * built by asking the code what its headers are would agree with any renaming, any reordering
 * and any column silently lost.
 */
const METRIC_HEADER =
  'computed_dive_number,status,date,time_in,duration_min,site,center,entry,salinity,water_body,' +
  'max_depth_m,avg_depth_m,water_temp_c,air_temp_c,visibility,visibility_m,' +
  'waves,current,surge,weather,suit,suit_thickness_mm,gear,features,weights_kg,weights_feel,buddy,' +
  'guide,course,title,notes,rating,cylinder_1_role,cylinder_1_material,cylinder_1_configuration,' +
  'cylinder_1_size_l,cylinder_1_size_basis,cylinder_1_working_pressure_bar,cylinder_1_o2_pct,cylinder_1_he_pct,' +
  'cylinder_1_start_pressure_bar,cylinder_1_end_pressure_bar';

/** The same forty-two columns for an imperial diver — four headers differ, and they are the four
 * §3 gives a unit pair. */
const IMPERIAL_HEADER =
  'computed_dive_number,status,date,time_in,duration_min,site,center,entry,salinity,water_body,' +
  'max_depth_ft,avg_depth_ft,water_temp_f,air_temp_f,visibility,visibility_ft,' +
  'waves,current,surge,weather,suit,suit_thickness_mm,gear,features,weights_lb,weights_feel,buddy,' +
  'guide,course,title,notes,rating,cylinder_1_role,cylinder_1_material,cylinder_1_configuration,' +
  'cylinder_1_size_l,cylinder_1_size_basis,cylinder_1_working_pressure_psi,cylinder_1_o2_pct,cylinder_1_he_pct,' +
  'cylinder_1_start_pressure_psi,cylinder_1_end_pressure_psi';

/** The file with its byte-order mark taken off, split into records. The mark is `format/csv.ts`'s
 * and is asserted there by code point; here it would only be an invisible character in front of
 * every expectation. */
const records = (text: string): string[] => text.slice(1).split('\r\n');

/** The awkward note the brief asks for by name: a quote, a comma and a newline in one value. */
const AWKWARD_NOTE = 'said ",\nthen left';

/** The site name §5 names as the duplicate case, and the one that decides whether a spreadsheet
 * shows Czech or mojibake. */
const CZECH_SITE = 'Divoká Šárka';

const almostEmpty = dive({ date: '2026-08-16' });

/** One of the diver's own items (#58), as the gear list holds it. */
const item = (id: string, name: string | null, type: string | null, over: Partial<GearItem> = {}): GearItem => ({
  id,
  name,
  type,
  retiredAt: null,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
  deletedAt: null,
  dirty: true,
  ...over,
});
/** A torch and a regulator, listed torch first so the cell's regulator-first order is the
 * comparator's and not the list's; and an item deleted on another device. */
const BIG_TORCH = item('gear-torch', 'Big torch', 'torch');
const REGULATOR = item('gear-reg', 'Apeks XTX50', 'regulator', { retiredAt: '2026-08-10T00:00:00.000Z' });
const LOST_FINS = item('gear-fins', 'Lost fins', 'fins', { deletedAt: '2026-08-12T00:00:00.000Z' });
const GEAR = [BIG_TORCH, REGULATOR, LOST_FINS];

const full = dive({
  date: '2026-08-17',
  timeIn: '09:15',
  durationMin: 47,
  siteName: CZECH_SITE,
  maxDepthM: 24.6,
  waterTempC: 12,
  gear: [BIG_TORCH.id, REGULATOR.id],
  features: ['wreck', 'night'],
  course: 'AOW · Deep',
  weightsKg: 6.5,
  notes: AWKWARD_NOTE,
  rating: 4,
  tanks: [
    tank({
      role: 'back',
      material: 'steel',
      configuration: 'single',
      sizeL: 12,
      workingBar: 232,
      o2Pct: 32,
      startBar: 210,
      endBar: 60,
    }),
  ],
});

describe('csvExport — the header row', () => {
  it('names every column, in metric', () => {
    expect(records(csvExport(source(), 'metric').text)[0]).toBe(METRIC_HEADER);
  });

  it('names the diver’s own units in the four columns that have a pair', () => {
    expect(records(csvExport(source(), 'imperial').text)[0]).toBe(IMPERIAL_HEADER);
  });

  it('is the whole file for a logbook with no dives', () => {
    // "Nothing here" and "the export failed" are different answers, and a header row on its own
    // is the first one.
    expect(csvExport(source(), 'metric').text.slice(1)).toBe(`${METRIC_HEADER}\r\n`);
  });
});

// #58, and #65's rule: the gear cell names the items the list resolves to, in `compareGear`'s
// order, and skips every member that is not the id of a live item — a number, a null, a blank,
// an id this device has never seen, and an item deleted on another device. A retired item is
// still the diver's gear on that dive, so it is named.
it('names the gear a dive holds, skipping every member that names no live item', () => {
  const odd = dive({
    date: '2026-08-18',
    gear: [3, null, '', '<unknown id>', BIG_TORCH.id, REGULATOR.id, LOST_FINS.id] as never,
  });
  const [header, row] = records(csvExport(source({ dives: [odd], gearItems: GEAR }), 'metric').text);
  expect(row!.split(',')[header!.split(',').indexOf('gear')]).toBe('Apeks XTX50; Big torch');
});

// #40: the `status` column stays for a stable file format, and its cell is always `logged` —
// even for a legacy row still stored as planned, which is an ordinary dive now.
it('writes logged in the status cell, whatever a legacy row stores', () => {
  const legacy = { ...dive({ date: '2026-08-18' }), status: 'planned' } as never;
  const [header, row] = records(csvExport(source({ dives: [legacy] }), 'metric').text);
  expect(row!.split(',')[header!.split(',').indexOf('status')]).toBe('logged');
});

// The JSON's half of the same promise: a stray `status` on what it is handed cannot override the
// `logged` it writes, and the key keeps its place after `id`, where the column always stood.
it('writes logged as a JSON dive’s status, after its id, whatever a legacy row stores', () => {
  const legacy = { ...dive({ id: 'legacy', date: '2026-08-18' }), status: 'planned' } as never;
  const parsed = JSON.parse(jsonExport(source({ dives: [legacy] })).text) as {
    dives: Record<string, unknown>[];
  };
  expect(parsed.dives[0]?.status).toBe('logged');
  expect(Object.keys(parsed.dives[0] ?? {}).slice(0, 2)).toEqual(['id', 'status']);
});

describe('csvExport — a whole file, written out', () => {
  it('is exactly this, for a metric diver with 100 dives before Ponor', () => {
    const text = csvExport(
      source({ dives: [full, almostEmpty], gearItems: GEAR, divesBefore: 100 }),
      'metric',
    ).text;
    expect(text.slice(1)).toBe(
      [
        METRIC_HEADER,
        // The dive with almost nothing on it: three values and thirty-nine empty positions,
        // still in their columns. §0.4 — a gap is not a zero and not an empty string that reads
        // as a value.
        '101,logged,2026-08-16,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,',
        // The full one. The note is quoted and its quote doubled; the Czech site name is
        // untouched; the gear is one cell of the items' names.
        '102,logged,2026-08-17,09:15,47,Divoká Šárka,,,,,24.6,,12,,,,,,,,,,Apeks XTX50; Big torch,wreck night,6.5,,,,AOW · Deep,,' +
          '"said "",\nthen left",4,back,steel,single,12,,232,32,,210,60',
        '',
      ].join('\r\n'),
    );
  });

  it('converts the figures and leaves the text alone, for an imperial diver', () => {
    const text = csvExport(source({ dives: [full], gearItems: GEAR, divesBefore: 0 }), 'imperial').text;
    expect(records(text)[1]).toBe(
      // 24.6 m is 81 ft, 12 °C is 54 °F, 6.5 kg is 14 lb, and 232/210/60 bar are
      // 3365/3046/870 psi. The cylinder's 12 L stays 12 L: a cubic foot measures free gas
      // rather than water capacity, so §3's four pairs do not include one (format/units.ts).
      '1,logged,2026-08-17,09:15,47,Divoká Šárka,,,,,81,,54,,,,,,,,,,Apeks XTX50; Big torch,wreck night,14,,,,AOW · Deep,,' +
        '"said "",\nthen left",4,back,steel,single,12,,3365,32,,3046,870',
    );
  });
});

describe('csvExport — the computed dive number', () => {
  it('is the only computed column, and its header says so', () => {
    const header = records(csvExport(source(), 'metric').text)[0] ?? '';
    expect(header.startsWith('computed_dive_number,')).toBe(true);
    // The five other values §6 lists as computed are deliberately absent: each is one formula
    // away from columns that ARE here, and a derived figure in a grid of recorded ones has
    // nothing to mark it (§0.6's `=` is a formula to a spreadsheet).
    for (const absent of ['surface_interval', 'used_bar', 'rmv', 'mod', 'nitrogen', 'time_out']) {
      expect(header).not.toContain(absent);
    }
  });

  it('offsets by the diver’s pre-Ponor count', () => {
    const text = csvExport(source({ dives: [almostEmpty], divesBefore: 247 }), 'metric').text;
    expect(records(text)[1]?.startsWith('248,logged,')).toBe(true);
  });

  it('falls back to no offset when the stored count cannot be read', () => {
    // `readExportSource` hands the raw settings value through unchanged, so a corrupt row
    // degrades here exactly as it does on the dive list — offset 0 — rather than costing the
    // diver their export.
    const text = csvExport(source({ dives: [almostEmpty], divesBefore: '0x10' }), 'metric').text;
    expect(records(text)[1]?.startsWith('1,logged,')).toBe(true);
  });

  it('numbers a dive dated ahead like any other', () => {
    // #40: a dive written before diving is an ordinary dive, so its number is not an empty cell.
    const ahead = dive({ date: '2099-08-18' });
    const text = csvExport(source({ dives: [almostEmpty, ahead] }), 'metric').text;
    expect(records(text)[1]?.startsWith('1,logged,2026-08-16,')).toBe(true);
    expect(records(text)[2]?.startsWith('2,logged,2099-08-18,')).toBe(true);
  });
});

describe('csvExport — order', () => {
  it('writes the dives oldest first, whatever order they arrive in', () => {
    const first = dive({ date: '2026-08-16' });
    const second = dive({ date: '2026-08-17' });
    const third = dive({ date: '2026-08-18' });
    const text = csvExport(source({ dives: [third, first, second] }), 'metric').text;
    expect(records(text).slice(1, 4).map((line) => line.slice(0, 12))).toEqual([
      '1,logged,202',
      '2,logged,202',
      '3,logged,202',
    ]);
    expect(records(text)[1]).toContain('2026-08-16');
    expect(records(text)[3]).toContain('2026-08-18');
  });
});

describe('csvExport — cylinders', () => {
  const three = dive({
    date: '2026-08-20',
    tanks: [
      tank({ material: 'steel', startBar: 200 }),
      tank({ material: 'alu', startBar: 190 }),
      tank({ material: 'alu', startBar: 180 }),
    ],
  });

  it('gives every cylinder its own block, sized to the widest rig in the logbook', () => {
    const header = records(csvExport(source({ dives: [almostEmpty, three] }), 'metric').text)[0] ?? '';
    expect(header).toContain('cylinder_1_material');
    expect(header).toContain('cylinder_2_material');
    expect(header).toContain('cylinder_3_end_pressure_bar');
    expect(header).not.toContain('cylinder_4_');
  });

  it('writes every cylinder’s pressure, not just the first', () => {
    const line = records(csvExport(source({ dives: [three] }), 'metric').text)[1] ?? '';
    expect(line.endsWith(',,steel,,,,,,,200,,,alu,,,,,,,190,,,alu,,,,,,,180,')).toBe(true);
  });

  it('leaves the blocks a dive does not fill as empty positions', () => {
    const text = csvExport(source({ dives: [full, three] }), 'metric').text;
    // `full` has one cylinder in a logbook whose widest rig is three, so its row still carries
    // three blocks and the last two are empty.
    expect(records(text)[1]?.endsWith(',back,steel,single,12,,232,32,,210,60,,,,,,,,,,,,,,,,,,,,')).toBe(true);
  });

  it('says which cylinder size was assumed, in the size_basis cell', () => {
    const assumed = dive({
      date: '2026-08-21',
      tanks: [tank({ role: 'back', material: 'steel', sizeL: 12, sizeBasis: 'assumed', startBar: 200 })],
    });
    const [header, line] = records(csvExport(source({ dives: [assumed] }), 'metric').text);
    const cells = (line ?? '').split(',');
    const at = (name: string) => cells[(header ?? '').split(',').indexOf(name)];
    expect(at('cylinder_1_size_basis')).toBe('assumed');
    expect(at('cylinder_1_size_l')).toBe('12');
    expect(at('cylinder_1_role')).toBe('back');
  });

  it('keeps one block for a logbook that has recorded no cylinder at all', () => {
    const header = records(csvExport(source({ dives: [almostEmpty] }), 'metric').text)[0] ?? '';
    expect(header).toContain('cylinder_1_material');
    expect(header).not.toContain('cylinder_2_');
  });
});

describe('csvExport — the decimal mark', () => {
  it('stays a point when the app is in Czech', () => {
    // `figureText` (format/units.ts) writes `41,2` for a Czech reader, and is right to — for a
    // sentence. A comma inside a number in a comma-separated file is the one ambiguity the
    // quoting rules exist to prevent, and it would make a Czech diver's archive a different
    // format from an English diver's.
    setActiveLanguage('cs');
    const line = records(csvExport(source({ dives: [full] }), 'metric').text)[1] ?? '';
    expect(line).toContain(',24.6,');
    expect(line).not.toContain('24,6');
  });
});

describe('csvExport — the file name', () => {
  it('is the app, the sheet and the day it was taken', () => {
    expect(csvExport(source(), 'metric').name).toBe('ponor-dives-2026-09-06.csv');
  });
});

describe('jsonExport', () => {
  const site: DiveSite = {
    id: 'site-1',
    name: CZECH_SITE,
    country: 'CZ',
    latitude: 50.1,
    longitude: 14.3,
    salinity: 'fresh',
    waterBody: 'quarry',
    entry: ['shore'],
    maxDepthM: 18,
    siteTypes: [],
    suitableFor: null,
    altNames: [],
    description: null,
    wreckName: null,
    wreckSunkYear: null,
    regionId: null,
    minDepthM: null,
    research: null,
    notice: null,
    source: null,
    pictures: [],
    rejectedAt: null,
    rejectionNote: null,
    altitudeM: null,
    createdBy: 'me',
    status: 'active',
    mergedInto: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    deletedAt: null,
    dirty: false,
  };
  const card: Certification = {
    id: 'cert-1',
    agency: 'SSI',
    course: 'Open Water',
    cardNumber: '12345',
    issuedOn: '2020-05-01',
    expiresOn: null,
    neverExpires: false,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    deletedAt: null,
    dirty: false,
  };

  it('opens with what the file is, when it was taken and what units it is in', () => {
    const text = jsonExport(source({ divesBefore: 100 })).text;
    expect(
      text.startsWith(
        '{\n' +
          '  "format": "ponor-logbook-export",\n' +
          '  "version": 9,\n' +
          '  "exportedAt": "2026-09-06T08:30:00.000Z",\n' +
          '  "units": "si",\n' +
          '  "divesBefore": 100,\n',
      ),
    ).toBe(true);
  });

  it('carries a card that does not expire as neverExpires (#144)', () => {
    const text = jsonExport(source({ certifications: [{ ...card, neverExpires: true }] })).text;

    expect(JSON.parse(text).certifications[0]).toMatchObject({ expiresOn: null, neverExpires: true });
  });

  it('writes a pre-Ponor count it cannot read as null rather than as nought', () => {
    // A `0` here would silently renumber a rebuilt logbook by the diver's whole history.
    expect(jsonExport(source({ divesBefore: 'nonsense' })).text).toContain('"divesBefore": null');
  });

  it('is SI whatever the diver’s Settings say, because nothing here takes a unit system', () => {
    // The signature is the guarantee: `jsonExport` has no `system` parameter to be given the
    // wrong one, and the depth below is the stored metre value.
    expect(jsonExport(source({ dives: [full] })).text).toContain('"maxDepthM": 24.6');
  });

  it('carries every table the export covers', () => {
    const text = jsonExport(
      source({
        dives: [full],
        certifications: [card],
        diveSites: [site],
        diveCenters: [],
      }),
    ).text;
    // The cylinder presets are gone (#44), and so is their key; version 3 adds the gear (#58).
    expect(text).not.toContain('gearPresets');
    expect(text).toContain('"gearItems": []');
    expect(text).toContain('"Open Water"');
    expect(text).toContain('"12345"');
    expect(text).toContain(`"name": "${CZECH_SITE}"`);
    expect(text).toContain('"diveCenters": []');
  });

  it('exports a site’s and a centre’s #31 facts with the row', () => {
    // #31: the export carries the diver's own catalogue rows whole, so the new columns travel
    // with them rather than through a list of fields here.
    const centre: DiveCenter = {
      id: 'centre-1',
      name: 'Nautica Vis',
      country: 'HR',
      latitude: null,
      longitude: null,
      website: null,
      address: 'Otok Vis, Kut 12',
      phone: null,
      email: null,
      openingHours: null,
      services: ['air'],
      agencies: [],
      siteIds: ['site-1', 'site-9'],
      description: null,
      source: null,
      rejectedAt: null,
      rejectionNote: null,
      createdBy: 'me',
      status: 'active',
      mergedInto: null,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
      deletedAt: null,
      dirty: false,
    };
    const wreck: DiveSite = { ...site, siteTypes: ['wreck'], altNames: ['Teti wreck'] };

    const parsed = JSON.parse(jsonExport(source({ diveSites: [wreck], diveCenters: [centre] })).text) as {
      diveSites: DiveSite[];
      diveCenters: DiveCenter[];
    };

    expect(parsed.diveSites[0]?.altNames).toEqual(['Teti wreck']);
    expect(parsed.diveSites[0]?.siteTypes).toEqual(['wreck']);
    expect(parsed.diveCenters[0]?.services).toEqual(['air']);
    // #196: whole, a site this file does not carry included. The ids are the server's own.
    expect(parsed.diveCenters[0]?.siteIds).toEqual(['site-1', 'site-9']);
  });

  /** 9 since #267, when a site's `pictures` arrive; 8 since #196, when a centre's `siteIds` arrive; 6 since #147, when the username and the name arrive; 5 since #144: in a file of 4 or lower an empty
   * `expiresOn` could be either state, and a reader has to know which kind of file says *Doesn't expire*. */
  it('the export version is 9', () => {
    expect(JSON.parse(jsonExport(source()).text).version).toBe(9);
  });

  it('carries the username and the name after the pre-Ponor count, null when the phone knows none (#147)', () => {
    const text = jsonExport(source({ divesBefore: 100, username: 'jana.d', name: 'Jana' })).text;
    expect(text).toContain('  "divesBefore": 100,\n  "username": "jana.d",\n  "name": "Jana",\n');
    expect(JSON.parse(jsonExport(source()).text)).toMatchObject({ username: null, name: null });
  });

  it('carries each live place version as held, without the dirty flag (#55)', () => {
    const version = {
      id: 'place-1',
      kind: 'site' as const,
      fields: { name: 'Kotelna II', latitude: 50.1, longitude: 14.4 },
      waiting: { name: 'suggestion-1' },
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-02T00:00:00.000Z',
      deletedAt: null,
      dirty: true,
    };
    const parsed = JSON.parse(jsonExport(source({ placeVersions: [version] })).text) as {
      placeVersions: unknown[];
    };
    const { dirty: _dirty, ...expected } = version;
    expect(parsed.placeVersions).toEqual([expected]);
  });

  it('carries the diver’s gear items, retired ones included, without the sync flag (#58)', () => {
    // A dive's `gear` holds ids, so the file that could rebuild the logbook has to hold what they
    // name. Every live item goes, a retired one too: it still names the gear on the dives that
    // used it.
    const parsed = JSON.parse(jsonExport(source({ dives: [full], gearItems: [BIG_TORCH, REGULATOR] })).text) as {
      dives: { gear: unknown }[];
      gearItems: unknown[];
    };

    expect(parsed.dives[0]?.gear).toEqual([BIG_TORCH.id, REGULATOR.id]);
    expect(parsed.gearItems).toEqual([
      {
        id: 'gear-torch',
        name: 'Big torch',
        type: 'torch',
        retiredAt: null,
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
        deletedAt: null,
      },
      {
        id: 'gear-reg',
        name: 'Apeks XTX50',
        type: 'regulator',
        retiredAt: '2026-08-10T00:00:00.000Z',
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
        deletedAt: null,
      },
    ]);
  });

  it('includes a dive’s profile, keyed by the dive’s own id — the CSV has no shape for one', () => {
    // DESIGN.md §8 calls the JSON "the file that could rebuild the logbook"; a profile left
    // out of it would make that sentence false the moment a diver imported dives and then
    // exported.
    const row = {
      id: 'dive-1',
      series: [[0.57, 1.27, 27.7, 188.9]] as DiveSample[],
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
      deletedAt: null,
      dirty: false,
    };

    const parsed = JSON.parse(jsonExport(source({ diveSamples: [row] })).text) as {
      diveSamples: unknown[];
    };

    expect(parsed.diveSamples).toEqual([
      {
        id: row.id,
        series: row.series,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        deletedAt: row.deletedAt,
      },
    ]);
  });

  it('keeps a diver’s awkward note exactly, escaped by JSON’s own rules', () => {
    expect(jsonExport(source({ dives: [full] })).text).toContain(
      '"notes": "said \\",\\nthen left"',
    );
  });

  it('leaves out the sync flag, which is this phone’s and not the diver’s', () => {
    const text = jsonExport(
      source({ dives: [full], certifications: [card], gearItems: GEAR, diveSites: [site] }),
    ).text;
    expect(text).not.toContain('"dirty"');
  });

  it('writes the dives in the same order the sheet does', () => {
    const text = jsonExport(
      source({ dives: [dive({ date: '2026-08-18' }), dive({ date: '2026-08-16' })] }),
    ).text;
    expect(text.indexOf('2026-08-16')).toBeLessThan(text.indexOf('2026-08-18'));
  });

  it('ends with a newline, so the file is a whole line', () => {
    expect(jsonExport(source()).text.endsWith('}\n')).toBe(true);
  });

  it('is named for the app, the whole logbook and the day it was taken', () => {
    expect(jsonExport(source()).name).toBe('ponor-logbook-2026-09-06.json');
  });

  it('is valid JSON, checked with the platform’s parser rather than one of ours', () => {
    const parsed: unknown = JSON.parse(
      jsonExport(source({ dives: [full], diveSites: [site] })).text,
    );
    expect((parsed as { dives: unknown[] }).dives).toHaveLength(1);
    expect((parsed as { diveSites: unknown[] }).diveSites).toHaveLength(1);
  });
});

// #216, the owner's pick: a part leaves the app only as one. The sheet has nowhere to say it but its name.
describe('part of a logbook', () => {
  const part = source({ dives: [dive({ date: '2026-08-16' })], part: true });

  it('is named as one, in both files', () => {
    expect(csvExport(part, 'metric').name).toBe('ponor-dives-part-2026-09-06.csv');
    expect(jsonExport(part).name).toBe('ponor-logbook-part-2026-09-06.json');
  });

  it('says inside the JSON that it is not complete, before anything it holds', () => {
    expect(jsonExport(part).text).toContain('"version": 9,\n  "complete": false,\n  "exportedAt"');
  });

  // A file with nothing to say of it says nothing: with a first download that never began, the app
  // cannot promise there is no more in the account.
  it('is the only file that says anything about it', () => {
    expect(JSON.parse(jsonExport(source()).text)).not.toHaveProperty('complete');
    expect(JSON.parse(jsonExport(source({ part: false })).text)).not.toHaveProperty('complete');
    expect(csvExport(source({ part: false }), 'metric').name).toBe('ponor-dives-2026-09-06.csv');
  });

  // Review of PR #217: the dives come down by when they were last changed, so earlier ones can be missing, and
  // a number counted without them is wrong for good in a file that is kept.
  it('numbers no dive in the sheet, and is the same sheet otherwise', () => {
    const rows = (of: ExportSource) => csvExport(of, 'metric').text.split('\r\n').map((line) => line.split(','));
    const [header, first] = rows(part);
    expect(header![0]).toContain('computed_dive_number');
    expect(first![0]).toBe('');
    const [sameHeader, same] = rows({ ...part, part: false });
    expect(same![0]).toBe('1');
    expect([header, first!.slice(1)]).toEqual([sameHeader, same!.slice(1)]);
  });
});

describe('isOwnCatalogueRow', () => {
  const row = (over: Partial<Pick<DiveSite, 'createdBy' | 'dirty'>>) => ({
    createdBy: null,
    dirty: false,
    ...over,
  });

  it('claims a row the server says this diver created', () => {
    expect(isOwnCatalogueRow(row({ createdBy: 'me' }), 'me')).toBe(true);
  });

  it('does not claim another diver’s row', () => {
    expect(isOwnCatalogueRow(row({ createdBy: 'someone-else' }), 'me')).toBe(false);
  });

  it('claims a row created on this device that has not been pushed yet', () => {
    // `created_by` is stripped on the way in (db/catalogue.ts's SERVER_AUTHORED), so a site
    // added on a boat has none until a push is echoed back. On `created_by` alone this is
    // exactly the row an export would drop.
    expect(isOwnCatalogueRow(row({ createdBy: null, dirty: true }), 'me')).toBe(true);
  });

  it('claims an unpushed row even with nobody signed in', () => {
    expect(isOwnCatalogueRow(row({ createdBy: null, dirty: true }), null)).toBe(true);
  });

  it('does not claim a clean row whose author is unknown', () => {
    // §5 severs authorship when a diver deletes their account, so a null `created_by` on a
    // pulled row is somebody else's — which is why the two tiers are separate conditions.
    expect(isOwnCatalogueRow(row({ createdBy: null }), 'me')).toBe(false);
  });

  it('claims nothing at all when nobody is signed in and nothing is pending', () => {
    expect(isOwnCatalogueRow(row({ createdBy: 'me' }), null)).toBe(false);
  });

  it('does not read two unknowns as a match', () => {
    // Nobody signed in, and a pulled row whose author has deleted their account. Without the
    // `ownerId !== null` guard these two nulls compare equal and the export would claim a
    // stranger's site as this diver's data.
    expect(isOwnCatalogueRow(row({ createdBy: null }), null)).toBe(false);
  });
});

describe('a centre is the same question as a site', () => {
  it('is answered by the same rule', () => {
    const center: Pick<DiveCenter, 'createdBy' | 'dirty'> = { createdBy: 'me', dirty: false };
    expect(isOwnCatalogueRow(center, 'me')).toBe(true);
  });
});
