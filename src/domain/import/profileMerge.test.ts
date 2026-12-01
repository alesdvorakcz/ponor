import { dive } from '../diveFixture';
import { withAssumption } from '../cylinders';
import { type Tank } from '../types';
import { type ImportedDive } from './types';
import {
  MEASURED_FIELDS,
  measuredChanges,
  mergedCylinders,
  mergedPatch,
  movePairing,
  offerKey,
  proposePairing,
  settingOffers,
  type Pairing,
} from './profileMerge';

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: 'back',
  material: null,
  configuration: null,
  sizeL: null,
  workingBar: null,
  o2Pct: 21,
  hePct: null,
  startBar: null,
  endBar: null,
  sizeBasis: null,
  ...over,
});

const air = tank();
const ean50 = tank({ role: 'deco', o2Pct: 50 });
const ean80 = tank({ role: 'deco', o2Pct: 80 });

describe('measuredChanges', () => {
  it('lists what the file measured differently, in the board row order', () => {
    const d = dive({ timeIn: '10:30', maxDepthM: 25, durationMin: 40, avgDepthM: null, waterTempC: null });
    const changes = measuredChanges(d, {
      date: d.date,
      timeIn: '10:32',
      maxDepthM: 24.3,
      durationMin: 41,
      avgDepthM: 14.2,
      waterTempC: 18,
    });
    expect(changes.map((c) => c.field)).toEqual([
      'timeIn',
      'maxDepthM',
      'durationMin',
      'avgDepthM',
      'waterTempC',
    ]);
    expect(changes.map((c) => c.kind)).toEqual(['change', 'change', 'change', 'fill', 'fill']);
    expect(changes[0]).toEqual({ field: 'timeIn', kind: 'change', yours: '10:30', computer: '10:32' });
    expect(changes[3]).toEqual({ field: 'avgDepthM', kind: 'fill', yours: null, computer: 14.2 });
  });

  it('puts a different date first', () => {
    const d = dive({ date: '2026-08-16', timeIn: '10:30' });
    const changes = measuredChanges(d, { date: '2026-08-17', timeIn: '10:32' });
    expect(changes.map((c) => c.field)).toEqual(['date', 'timeIn']);
    expect(changes[0]?.kind).toBe('change');
    expect(MEASURED_FIELDS[0]).toBe('date');
  });

  it('never lists a field the file leaves null, nor an equal one', () => {
    const d = dive({ timeIn: '10:30', maxDepthM: 25, durationMin: 40 });
    const changes = measuredChanges(d, {
      date: d.date,
      timeIn: '10:30',
      maxDepthM: null,
      durationMin: 41,
    });
    expect(changes.map((c) => c.field)).toEqual(['durationMin']);
  });
});

describe('proposePairing', () => {
  it('pairs the back gas and a deco gas of the same mix, and skips the rest', () => {
    const tanks = [tank({ sizeL: 12 }), tank({ role: 'deco', sizeL: 7, o2Pct: 50 })];
    expect(proposePairing(tanks, [air, ean50, ean80])).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'cylinder', index: 1 },
      { kind: 'skip' },
    ]);
  });

  it('pairs a sidemount pair by its mix', () => {
    const sidemount = [tank({ role: 'left' }), tank({ role: 'right' })];
    expect(proposePairing(sidemount, [air])).toEqual([{ kind: 'cylinder', index: 0 }]);
    expect(proposePairing(sidemount, [air, air])).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'cylinder', index: 1 },
    ]);
  });

  it('adds a gas when there is no cylinder to take it', () => {
    expect(proposePairing([], [air, ean50])).toEqual([{ kind: 'add' }, { kind: 'skip' }]);
    expect(proposePairing([ean50], [air])).toEqual([{ kind: 'add' }]);
  });

  it('does not match the same oxygen with different helium', () => {
    const tanks = [air, tank({ role: 'deco', o2Pct: 50, hePct: 20 })];
    expect(proposePairing(tanks, [air, ean50])).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'skip' },
    ]);
  });

  it('pairs a cylinder at most once', () => {
    expect(proposePairing([air, ean50], [air, ean50, ean50])).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'cylinder', index: 1 },
      { kind: 'skip' },
    ]);
  });

  it('never matches a cylinder with no oxygen figure', () => {
    const unknown = tank({ role: 'deco', o2Pct: null });
    expect(proposePairing([air, unknown], [air, unknown])).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'skip' },
    ]);
  });
});

describe('movePairing', () => {
  it('moves one gas to another choice without touching the rest', () => {
    const before: Pairing[] = [
      { kind: 'cylinder', index: 0 },
      { kind: 'cylinder', index: 1 },
      { kind: 'skip' },
    ];
    expect(movePairing(before, 2, { kind: 'cylinder', index: 1 })).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'skip' },
      { kind: 'cylinder', index: 1 },
    ]);
  });

  it('leaves the other gases alone when the move is to add or skip', () => {
    const before: Pairing[] = [{ kind: 'cylinder', index: 0 }, { kind: 'cylinder', index: 1 }];
    expect(movePairing(before, 1, { kind: 'add' })).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'add' },
    ]);
  });
});

const gas = (over: Partial<Tank> = {}): Tank =>
  tank({ sizeL: 12, workingBar: 200, startBar: 200, endBar: 60, ...over });

const file = (
  tanks: Tank[],
  over: Partial<ImportedDive['dive']> = {},
): ImportedDive => ({
  importId: 'file-1',
  dive: {
    date: '2026-08-16',
    timeIn: '10:32',
    maxDepthM: 24.3,
    importDevice: 'Suunto D5',
    tanks,
    ...over,
  },
  series: null,
});

const cyl = (index: number): Pairing[] => [{ kind: 'cylinder', index }];
const none = (refused: string[] = []) => new Set(refused);

describe('settingOffers', () => {
  it('offers a size and a missing working pressure, but not an equal mix', () => {
    const offers = settingOffers([tank({ sizeL: 15 })], [gas()], cyl(0));
    expect(offers).toEqual([
      { gas: 0, field: 'size', yours: 'value' },
      { gas: 0, field: 'workingBar', yours: 'empty' },
    ]);
  });

  it('offers an assumed cylinder one size row and no working pressure', () => {
    const assumed = withAssumption(tank(), 'EG');
    expect(settingOffers([assumed], [gas()], cyl(0))).toEqual([
      { gas: 0, field: 'size', yours: 'assumed' },
    ]);
  });

  it('offers a twinset no size or working pressure, but still a differing mix', () => {
    const twin = tank({ configuration: 'twinset', sizeL: 12, workingBar: 232 });
    expect(settingOffers([twin], [gas({ o2Pct: 32 })], cyl(0))).toEqual([
      { gas: 0, field: 'mix', yours: 'value' },
    ]);
  });

  it('treats a size marked not specified as empty', () => {
    const t = tank({ sizeBasis: 'not_specified', workingBar: 200 });
    expect(settingOffers([t], [gas()], cyl(0))).toEqual([{ gas: 0, field: 'size', yours: 'empty' }]);
  });

  it('offers every setting the gas carries as empty for an added cylinder', () => {
    expect(settingOffers([], [gas({ o2Pct: 32 })], [{ kind: 'add' }]).map((o) => [o.field, o.yours])).toEqual([
      ['size', 'empty'],
      ['workingBar', 'empty'],
      ['mix', 'empty'],
    ]);
    expect(settingOffers([], [gas({ sizeL: null })], [{ kind: 'add' }]).map((o) => o.field)).toEqual([
      'workingBar',
      'mix',
    ]);
  });

  it('offers nothing for a skipped gas', () => {
    expect(settingOffers([air], [gas()], [{ kind: 'skip' }])).toEqual([]);
  });

  it('keys an offer by gas and field', () => {
    expect(offerKey({ gas: 1, field: 'size' })).toBe('1:size');
  });
});

describe('mergedPatch', () => {
  it('writes what the file measured and sets, and nothing else of the dive', () => {
    const d = dive({ timeIn: '10:30', maxDepthM: 25, siteName: 'Reef', buddy: 'Eva', notes: 'hi', tanks: [tank({ sizeL: 15 })] });
    const patch = mergedPatch(d, file([gas()]), 'suunto', { pairing: cyl(0), refused: none() });
    expect(patch).toEqual({
      date: '2026-08-16',
      timeIn: '10:32',
      maxDepthM: 24.3,
      tanks: [
        tank({ sizeL: 12, workingBar: 200, startBar: 200, endBar: 60, sizeBasis: null }),
      ],
      importSource: 'suunto',
      importId: 'file-1',
      importDevice: 'Suunto D5',
    });
    for (const key of ['siteName', 'buddy', 'notes', 'gear']) expect(key in patch).toBe(false);
  });

  it('keeps the diver size when it is refused', () => {
    const d = dive({ tanks: [tank({ sizeL: 15 })] });
    const patch = mergedPatch(d, file([gas()]), 's', { pairing: cyl(0), refused: none(['0:size']) });
    expect(patch.tanks?.[0]?.sizeL).toBe(15);
    expect(patch.tanks?.[0]?.workingBar).toBe(200);
  });

  it('keeps an assumed cylinder whole when its size is refused', () => {
    const assumed = withAssumption(tank(), 'EG');
    const d = dive({ tanks: [assumed] });
    const kept = mergedPatch(d, file([gas({ sizeL: 10, workingBar: 232 })]), 's', {
      pairing: cyl(0),
      refused: none(['0:size']),
    }).tanks?.[0];
    expect(kept).toMatchObject({
      sizeL: assumed.sizeL,
      material: assumed.material,
      workingBar: assumed.workingBar,
      sizeBasis: 'assumed',
      startBar: 200,
    });
  });

  it('drops the whole assumption when the computer size is taken', () => {
    const d = dive({ tanks: [withAssumption(tank(), 'EG')] });
    const taken = mergedPatch(d, file([gas({ sizeL: 10, workingBar: 232 })]), 's', {
      pairing: cyl(0),
      refused: none(),
    }).tanks?.[0];
    expect(taken).toMatchObject({ sizeL: 10, workingBar: 232, material: null, sizeBasis: null });
  });

  it('leaves a twinset size and working pressure alone', () => {
    const twin = tank({ configuration: 'twinset', sizeL: 12, workingBar: 232 });
    const patch = mergedPatch(dive({ tanks: [twin] }), file([gas({ sizeL: 24, workingBar: 200 })]), 's', {
      pairing: cyl(0),
      refused: none(),
    });
    expect(patch.tanks?.[0]).toMatchObject({ sizeL: 12, workingBar: 232, startBar: 200, endBar: 60 });
  });

  it('writes accepted settings to both sidemount sides and pressures to the paired one', () => {
    const left = tank({ role: 'left', sizeL: 10, startBar: 200, endBar: 80 });
    const right = tank({ role: 'right', sizeL: 10, startBar: 200, endBar: 80 });
    const patch = mergedPatch(dive({ tanks: [left, right] }), file([gas({ o2Pct: 32 })]), 's', {
      pairing: cyl(0),
      refused: none(),
    });
    expect(patch.tanks?.[0]).toMatchObject({ role: 'left', sizeL: 12, o2Pct: 32, endBar: 60 });
    expect(patch.tanks?.[1]).toMatchObject({ role: 'right', sizeL: 12, o2Pct: 32, startBar: 200, endBar: 80 });
  });

  // Review ruling R8: a sidemount pair shares its settings, so they are offered once — by the gas
  // on the side paired first — and the second gas brings its pressures only. Otherwise the page
  // draws the pair's rows twice, and the second gas's write to its partner undoes a refusal.
  it('offers a sidemount pair’s settings once, and keeps a refusal against both gases’ writes', () => {
    const left = tank({ role: 'left', sizeL: 11.1, workingBar: 207, startBar: 200, endBar: 70 });
    const right = tank({ role: 'right', sizeL: 11.1, workingBar: 207, startBar: 200, endBar: 80 });
    const gases = [gas({ startBar: 205, endBar: 75 }), gas({ startBar: 210, endBar: 90 })];
    const pairing = proposePairing([left, right], gases);
    expect(pairing).toEqual([
      { kind: 'cylinder', index: 0 },
      { kind: 'cylinder', index: 1 },
    ]);
    expect(settingOffers([left, right], gases, pairing)).toEqual([
      { gas: 0, field: 'size', yours: 'value' },
      { gas: 0, field: 'workingBar', yours: 'value' },
    ]);

    const patch = mergedPatch(dive({ tanks: [left, right] }), file(gases), 's', {
      pairing,
      refused: none(['0:size']),
    });
    expect(patch.tanks?.[0]).toMatchObject({ role: 'left', sizeL: 11.1, workingBar: 200, startBar: 205, endBar: 75 });
    expect(patch.tanks?.[1]).toMatchObject({ role: 'right', sizeL: 11.1, workingBar: 200, startBar: 210, endBar: 90 });
  });

  it('offers the pair’s settings through whichever side was paired first', () => {
    const left = tank({ role: 'left', sizeL: 10 });
    const right = tank({ role: 'right', sizeL: 10 });
    const pairing: Pairing[] = [
      { kind: 'cylinder', index: 1 },
      { kind: 'cylinder', index: 0 },
    ];
    expect(settingOffers([left, right], [gas(), gas()], pairing).map((o) => o.gas)).toEqual([0, 0]);
  });

  it('changes only the pressure the gas carries', () => {
    const d = dive({ tanks: [tank({ sizeL: 12, workingBar: 200, startBar: 190, endBar: 50 })] });
    const patch = mergedPatch(
      d,
      file([tank({ o2Pct: 21, startBar: 210 })]),
      's',
      { pairing: cyl(0), refused: none() },
    );
    expect(patch.tanks?.[0]).toMatchObject({ startBar: 210, endBar: 50, sizeL: 12 });
  });

  it('adds a back cylinder to a dive without cylinders, and honours a refused size', () => {
    const d = dive({ tanks: [] });
    const added = mergedPatch(d, file([gas()]), 's', { pairing: [{ kind: 'add' }], refused: none() }).tanks;
    expect(added).toEqual([
      { ...gas(), role: 'back', sizeBasis: null, material: null, configuration: null, hePct: null },
    ]);
    const bare = mergedPatch(d, file([gas()]), 's', { pairing: [{ kind: 'add' }], refused: none(['0:size']) }).tanks;
    expect(bare?.[0]).toMatchObject({ sizeL: null, workingBar: 200, startBar: 200 });
    const noMix = mergedPatch(d, file([gas({ o2Pct: 32, hePct: 10 })]), 's', {
      pairing: [{ kind: 'add' }],
      refused: none(['0:mix']),
    }).tanks;
    expect(noMix?.[0]).toMatchObject({ o2Pct: null, hePct: null });
  });

  it('adds a deco cylinder when the dive has a back gas, and skips leave tanks alone', () => {
    const d = dive({ tanks: [tank({ sizeL: 12 })] });
    const added = mergedPatch(d, file([gas(), gas({ o2Pct: 50 })]), 's', {
      pairing: [{ kind: 'cylinder', index: 0 }, { kind: 'add' }],
      refused: none(),
    }).tanks;
    expect(added).toHaveLength(2);
    expect(added?.[1]).toMatchObject({ role: 'deco', o2Pct: 50, sizeBasis: null });
    const skipped = mergedPatch(d, file([gas()]), 's', { pairing: [{ kind: 'skip' }], refused: none() });
    expect(skipped.tanks).toEqual(d.tanks);
  });

  // Review ruling R12: a new cylinder is added only when it would hold something — a pressure the
  // gas measured, or a setting the diver took.
  describe('an added cylinder that would carry nothing', () => {
    const quiet = (over: Partial<Tank> = {}) => gas({ startBar: null, endBar: null, ...over });
    const refusingAll = (g: number) => [`${g}:size`, `${g}:workingBar`, `${g}:mix`];
    const add: Pairing = { kind: 'add' };

    it('is not added when every setting is left empty', () => {
      const d = dive({ tanks: [tank({ sizeL: 15 })] });
      const patch = mergedPatch(d, file([gas(), quiet({ o2Pct: 50 })]), 's', {
        pairing: [{ kind: 'cylinder', index: 0 }, add],
        refused: none(refusingAll(1)),
      });
      expect(patch.tanks).toHaveLength(1);
      expect(patch.tanks?.[0]).toMatchObject({ role: 'back', sizeL: 12 });
    });

    it('is not added for a gas with nothing to offer', () => {
      const bare = tank({ o2Pct: null });
      expect(mergedPatch(dive({ tanks: [] }), file([bare]), 's', { pairing: [add], refused: none() }).tanks).toEqual([]);
    });

    it('is added for its measured pressures alone', () => {
      const tanks = mergedPatch(dive({ tanks: [] }), file([gas()]), 's', {
        pairing: [add],
        refused: none(refusingAll(0)),
      }).tanks;
      expect(tanks).toEqual([
        tank({ role: 'back', o2Pct: null, startBar: 200, endBar: 60 }),
      ]);
    });

    it('leaves the back gas to the next addition while the dive has none', () => {
      const tanks = mergedPatch(dive({ tanks: [] }), file([quiet(), quiet({ o2Pct: 50 })]), 's', {
        pairing: [add, add],
        refused: none(refusingAll(0)),
      }).tanks;
      expect(tanks).toEqual([expect.objectContaining({ role: 'back', o2Pct: 50, sizeL: 12 })]);
    });

    it('takes no place among the merged cylinders, and the next addition stands where it would have', () => {
      const merged = mergedCylinders([tank({ sizeL: 15 })], [gas(), quiet({ o2Pct: 50 }), quiet({ o2Pct: 80 })], {
        pairing: [{ kind: 'cylinder', index: 0 }, add, add],
        refused: none(refusingAll(1)),
      });
      expect(merged.at).toEqual([0, null, 1]);
      expect(merged.tanks.map((t) => [t.role, t.o2Pct])).toEqual([
        ['back', 21],
        ['deco', 80],
      ]);
    });
  });
});
