import {
  ALU_RENTAL_COUNTRIES,
  BACK_GAS_SIZES,
  STAGE_SIZES,
  assumedCylinder,
  cylinderName,
  GAS_KINDS,
  blankBackGas,
  gasKind,
  isAssumptionEligible,
  isBackGas,
  namedCylinder,
  normalizeTanks,
  usesAssumedSize,
  withAssumption,
  withBackGas,
  withoutAssumedSize,
} from './cylinders';
import { finalizeTanks, isRecordedTank } from './diveFormSchema';
import { gasUsedLitres } from './derived';
import type { Tank } from './types';

describe('namedCylinder', () => {
  it('holds the spec table the spec fixes', () => {
    expect(namedCylinder('12')).toEqual({
      sizeL: 12,
      material: 'steel',
      workingBar: null,
    });
    expect(namedCylinder('AL80')).toEqual({
      sizeL: 11.1,
      material: 'alu',
      workingBar: 207,
    });
    expect(namedCylinder('AL40')).toEqual({
      sizeL: 5.7,
      material: 'alu',
      workingBar: 207,
    });
    expect(namedCylinder('7')).toEqual({
      sizeL: 7,
      material: 'steel',
      workingBar: null,
    });
  });
});

describe('cylinderName', () => {
  it.each([
    [{ sizeL: 11.1, material: 'alu' }, 'AL80'],
    [{ sizeL: 11.14, material: 'alu' }, 'AL80'],
    [{ sizeL: 11.1, material: 'steel' }, null],
    [{ sizeL: 12, material: 'steel' }, '12'],
    [{ sizeL: 12, material: null }, '12'],
    [{ sizeL: 12, material: 'alu' }, null],
    [{ sizeL: 5.7, material: 'alu' }, 'AL40'],
    [{ sizeL: 11, material: 'steel' }, null],
    [{ sizeL: null, material: 'steel' }, null],
  ])('reads %o as %s', (tank, name) => expect(cylinderName(tank as never)).toBe(name));
});

describe('assumedCylinder', () => {
  it.each([
    ['EG', 'AL80'],
    ['eg', 'AL80'],
    ['MV', 'AL80'],
    ['US', 'AL80'],
    ['HR', '12'],
    [null, '12'],
    ['', '12'],
  ])('%s assumes %s', (country, key) => expect(assumedCylinder(country)).toBe(key));

  it('holds the issue #44 list', () => {
    for (const c of [
      'EG',
      'SD',
      'JO',
      'SA',
      'MX',
      'BS',
      'KY',
      'BZ',
      'HN',
      'CU',
      'DO',
      'JM',
      'BB',
      'BQ',
      'CW',
      'AW',
      'TC',
      'VG',
      'VI',
      'PR',
      'LC',
      'GD',
      'DM',
      'AG',
      'KN',
      'VC',
      'TT',
      'MQ',
      'GP',
      'US',
      'TH',
      'ID',
      'PH',
      'MY',
      'MV',
    ])
      expect(ALU_RENTAL_COUNTRIES.has(c)).toBe(true);
    expect(ALU_RENTAL_COUNTRIES.size).toBe(35);
  });
});

describe('normalizeTanks', () => {
  it('splits a legacy sidemount entry into left and right, pressures on both, so gas used is unchanged', () => {
    const legacy = [
      {
        material: 'alu',
        configuration: 'sidemount',
        sizeL: 11.1,
        workingBar: 207,
        o2Pct: 32,
        hePct: null,
        startBar: 200,
        endBar: 90,
      },
    ];
    const tanks = normalizeTanks(legacy);
    expect(tanks.map((t) => [t.role, t.configuration, t.startBar, t.endBar])).toEqual([
      ['left', 'single', 200, 90],
      ['right', 'single', 200, 90],
    ]);
    expect(gasUsedLitres(tanks)).toBeCloseTo(2 * 11.1 * 110);
  });

  it('fills missing keys with null and gives the first entry the back role', () => {
    const [first, second] = normalizeTanks([{ sizeL: 12 }, { o2Pct: 50 }]);
    expect(first).toEqual({
      role: 'back',
      material: null,
      configuration: null,
      sizeL: 12,
      workingBar: null,
      o2Pct: null,
      hePct: null,
      startBar: null,
      endBar: null,
      sizeBasis: null,
    });
    expect(second?.role).toBeNull();
  });

  it('keeps a token this build does not know', () => {
    const [t] = normalizeTanks([{ role: 'sling', sizeBasis: 'measured', sizeL: 12 }]);
    expect(t?.role).toBe('sling');
    expect(t?.sizeBasis).toBe('measured');
  });

  it('reads a non-array as no cylinders, and drops entries that are not objects', () => {
    expect(normalizeTanks(null)).toEqual([]);
    expect(normalizeTanks('x')).toEqual([]);
    expect(normalizeTanks([3, null, { sizeL: 12 }])).toHaveLength(1);
  });
});

describe('usesAssumedSize', () => {
  it('is true only when an assumed cylinder contributed to gas used', () => {
    const t = (over: Partial<Tank>): Tank => ({
      ...normalizeTanks([{}])[0]!,
      ...over,
    });
    expect(
      usesAssumedSize([t({ sizeBasis: 'assumed', sizeL: 12, startBar: 210, endBar: 60 })]),
    ).toBe(true);
    expect(usesAssumedSize([t({ sizeBasis: 'assumed', sizeL: 12 })])).toBe(false);
    expect(usesAssumedSize([t({ sizeL: 12, startBar: 210, endBar: 60 })])).toBe(false);
  });
});

/** Task 6's blank cylinder, built literally: only the defaults, nothing recorded. */
const defaults: Tank = {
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
};
const assumed12: Tank = {
  ...defaults,
  sizeL: 12,
  material: 'steel',
  sizeBasis: 'assumed',
};

describe('isBackGas', () => {
  it.each([
    [null, 0, true],
    [null, 1, false],
    ['back', 2, true],
    ['left', 2, true],
    ['right', 2, true],
    ['stage', 0, false],
    ['deco', 0, false],
    ['bailout', 0, false],
    // A role this build does not know reads as the first cylinder's, so a foreign row shows as
    // the back gas instead of vanishing; its word stays stored (§10 store-and-flag).
    ['sling', 0, true],
    ['sling', 1, false],
  ])('reads role %s at index %s as %s', (role, index, expected) => {
    expect(isBackGas({ ...defaults, role: role as Tank['role'] }, index)).toBe(expected);
  });
});

describe('blankBackGas / withBackGas', () => {
  it('is air on a new dive and nothing at all on an edit, in the back role either way', () => {
    expect(blankBackGas('create')).toEqual(defaults);
    expect(blankBackGas('edit')).toEqual({ ...defaults, o2Pct: null });
  });
  it('puts the blank first only when no cylinder is back gas', () => {
    const deco: Tank = { ...defaults, role: 'deco', o2Pct: 50 };
    const blank = blankBackGas('edit');
    expect(withBackGas([deco], blank)).toEqual([blank, deco]);
    expect(withBackGas([], blank)).toEqual([blank]);
    const back: Tank = { ...defaults, sizeL: 12 };
    expect(withBackGas([back, deco], blank)).toEqual([back, deco]);
    // A first cylinder in a role this build does not know is the back gas, so nothing is added.
    const sling = { ...defaults, role: 'sling' as Tank['role'] };
    expect(withBackGas([sling], blank)).toEqual([sling]);
  });
});

describe('the named size lists', () => {
  it('hold exactly what the spec offers', () => {
    expect([...BACK_GAS_SIZES]).toEqual(['10', '12', '15', 'AL80']);
    expect([...STAGE_SIZES]).toEqual(['AL40', 'AL80', '7']);
  });
});

describe('normalizeTanks, unknown keys', () => {
  it('keeps a key a newer build stored', () => {
    const [t] = normalizeTanks([{ sizeL: 12, valve: 'din' }]);
    expect((t as unknown as Record<string, unknown>).valve).toBe('din');
    expect(t?.sizeL).toBe(12);
  });
});

describe('isRecordedTank', () => {
  it('does not count the defaults, or a role alone', () => {
    expect(isRecordedTank(defaults)).toBe(false);
    expect(isRecordedTank({ ...defaults, role: 'stage' })).toBe(false);
    expect(isRecordedTank({ ...defaults, o2Pct: null })).toBe(false);
  });
  it('counts any recorded figure, and a gas other than air', () => {
    expect(isRecordedTank({ ...defaults, startBar: 200 })).toBe(true);
    expect(isRecordedTank({ ...defaults, o2Pct: 32 })).toBe(true);
    expect(isRecordedTank({ ...defaults, hePct: 0 })).toBe(true);
    expect(isRecordedTank({ ...defaults, sizeL: 12 })).toBe(true);
  });
});

describe('withAssumption / withoutAssumedSize', () => {
  it('writes the assumed named spec with the assumed basis', () => {
    expect(withAssumption(defaults, 'EG')).toMatchObject({
      sizeL: 11.1,
      material: 'alu',
      workingBar: 207,
      sizeBasis: 'assumed',
    });
    expect(withAssumption(defaults, 'HR')).toMatchObject({ sizeL: 12, material: 'steel' });
  });
  it('takes the assumed size off again, and leaves any other tank alone', () => {
    expect(withoutAssumedSize({ ...assumed12, startBar: 200 })).toMatchObject({
      sizeL: null,
      material: null,
      workingBar: null,
      sizeBasis: null,
      startBar: 200,
    });
    const picked: Tank = { ...defaults, sizeL: 15, material: 'steel', sizeBasis: null };
    expect(withoutAssumedSize(picked)).toBe(picked);
  });
});

describe('isAssumptionEligible', () => {
  it.each([
    ['create, blank back gas', defaults, 0, 'create', true],
    ['create, picked 12 l', { ...defaults, sizeL: 12, material: 'steel' }, 0, 'create', false],
    ['create, not specified', { ...defaults, sizeBasis: 'not_specified' }, 0, 'create', false],
    // A cylinder the diver recorded anything about is never assumed over (#44, R10).
    ['create, carried material only', { ...defaults, material: 'steel' }, 0, 'create', false],
    ['create, carried working pressure only', { ...defaults, workingBar: 232 }, 0, 'create', false],
    ['create, stage at index 1', { ...defaults, role: 'stage' }, 1, 'create', false],
    ['create, assumed', assumed12, 0, 'create', true],
    ['edit, null size and no basis', defaults, 0, 'edit', false],
    ['edit, assumed', assumed12, 0, 'edit', true],
    ['edit, assumed stage', { ...assumed12, role: 'stage' }, 1, 'edit', false],
  ] as const)('%s', (_name, tank, index, mode, expected) => {
    expect(isAssumptionEligible(tank as Tank, index, mode)).toBe(expected);
  });
});

describe('finalizeTanks', () => {
  it('keeps an assumption only on a cylinder with a pressure', () => {
    const [kept] = finalizeTanks([{ ...assumed12, startBar: 210 }]);
    expect(kept).toMatchObject({ sizeL: 12, sizeBasis: 'assumed', startBar: 210 });
    const [stripped] = finalizeTanks([{ ...assumed12, o2Pct: 32 }]);
    expect(stripped).toMatchObject({ sizeL: null, material: null, sizeBasis: null, o2Pct: 32 });
  });
  // Review of #89, finding 3: a sidemount pair shares one size, so the assumption is kept or
  // dropped for the whole back gas at once — read from either side's gauge.
  it('decides an assumption once for the whole back gas', () => {
    const side = (role: 'left' | 'right', over: Partial<Tank> = {}): Tank => ({
      ...assumed12, role, configuration: 'single', ...over,
    });
    const kept = finalizeTanks([side('left', { startBar: 200, endBar: 100 }), side('right')]);
    expect(kept.map((one) => [one.role, one.sizeL, one.sizeBasis])).toEqual([
      ['left', 12, 'assumed'],
      ['right', 12, 'assumed'],
    ]);
    // No gauge read on either side: the assumption goes from both, and the pair the diver chose
    // stays — sidemount on air, with no size.
    expect(finalizeTanks([side('left'), side('right')]).map((one) => [one.role, one.sizeL, one.sizeBasis])).toEqual([
      ['left', null, null],
      ['right', null, null],
    ]);
  });
  it('drops a cylinder holding only the defaults', () => {
    expect(finalizeTanks([defaults])).toEqual([]);
    expect(finalizeTanks([assumed12])).toEqual([]);
  });
  it('keeps not specified as an answer', () => {
    expect(finalizeTanks([{ ...defaults, sizeBasis: 'not_specified', startBar: 200 }])).toEqual([
      { ...defaults, sizeBasis: 'not_specified', startBar: 200 },
    ]);
  });
  // R13: the back gas on air is what the diver breathed beside the deco, so a deco alone would
  // read as the dive's only gas.
  it('keeps a back gas on air beside another recorded cylinder', () => {
    const deco: Tank = { ...defaults, role: 'deco', o2Pct: 50, startBar: 200, endBar: 150 };
    expect(finalizeTanks([defaults, deco])).toEqual([defaults, deco]);
    // The assumption with no pressure still goes first, and the air it leaves is kept.
    expect(finalizeTanks([assumed12, deco])).toEqual([defaults, deco]);
  });
  it('drops a back gas holding nothing at all, even beside a deco', () => {
    const deco: Tank = { ...defaults, role: 'deco', o2Pct: 50, startBar: 200, endBar: 150 };
    expect(finalizeTanks([{ ...defaults, o2Pct: null }, deco])).toEqual([deco]);
  });
  it('keeps no air-only cylinder that is not back gas, and no air beside nothing', () => {
    const decoOnAir: Tank = { ...defaults, role: 'deco' };
    expect(finalizeTanks([defaults, decoOnAir])).toEqual([]);
    const deco: Tank = { ...defaults, role: 'deco', o2Pct: 50, startBar: 200 };
    expect(finalizeTanks([defaults, deco, decoOnAir])).toEqual([defaults, deco]);
  });
});

describe('gasKind', () => {
  it('reads helium first, then air at 21 % with no helium, then any other oxygen as nitrox', () => {
    expect(gasKind(21, null)).toBe('air');
    expect(gasKind(21, 0)).toBe('air');
    expect(gasKind(32, null)).toBe('nitrox');
    expect(gasKind(100, null)).toBe('nitrox');
    expect(gasKind(21, 35)).toBe('trimix');
    expect(gasKind(null, 35)).toBe('trimix');
  });
  it('chooses nothing without an oxygen figure', () => {
    expect(gasKind(null, null)).toBeNull();
    expect(gasKind(null, 0)).toBeNull();
  });
  it('offers the three kinds the form draws, in order', () => {
    expect(GAS_KINDS).toEqual(['air', 'nitrox', 'trimix']);
  });
});
