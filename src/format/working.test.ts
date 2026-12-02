import { withAssumption } from '../domain/cylinders';
import { gasUsedLitres, mod, nitrogenPct, rmv } from '../domain/derived';
import { type Dive, type Tank } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { formatDepth, formatGasUsed, formatPercent, formatRmv } from './display';
import { type UnitSystem } from './units';
import {
  gasUsedWorking,
  modWorking,
  n2Working,
  rmvWorking,
  surfaceIntervalWorking,
  timeOutWorking,
} from './working';

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: 'back', sizeBasis: null, material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232,
  o2Pct: 32, hePct: null, startBar: 200, endBar: 60, ...over,
});

type GasDive = Pick<Dive, 'tanks' | 'avgDepthM' | 'durationMin'>;
const gasDive = (over: Partial<GasDive> = {}): GasDive => ({ tanks: [tank()], avgDepthM: 14.2, durationMin: 47, ...over });

afterEach(() => {
  setActiveLanguage('en');
});

describe('timeOutWorking', () => {
  it('adds the duration to the time in', () => {
    expect(timeOutWorking({ timeIn: '10:05', durationMin: 47 })).toEqual({
      value: '10:52',
      mark: '=',
      lines: [
        { figure: '10:05', note: 'time in' },
        { figure: '47 min', note: 'duration' },
      ],
      result: '10:05 + 47 min = 10:52',
      notes: [],
    });
  });

  it('is null without a time in or a duration', () => {
    expect(timeOutWorking({ timeIn: null, durationMin: 47 })).toBeNull();
    expect(timeOutWorking({ timeIn: '10:05', durationMin: null })).toBeNull();
  });
});

describe('surfaceIntervalWorking', () => {
  const previous = { date: '2026-11-30', timeIn: '07:50', durationMin: 44 };

  it('takes the previous dive’s surfacing from this dive’s time in', () => {
    expect(surfaceIntervalWorking(previous, 128, { date: '2026-11-30', timeIn: '10:05' })).toEqual({
      value: '1 h 31 min',
      mark: '=',
      lines: [
        { figure: '08:34', note: 'dive #128 surfaced · 07:50 + 44 min' },
        { figure: '10:05', note: 'this dive went in' },
      ],
      result: '10:05 − 08:34 = 1 h 31 min',
      notes: ['It needs the time in of both dives.'],
    });
  });

  it('names the day when the previous dive was the day before', () => {
    const working = surfaceIntervalWorking(
      { date: '2026-11-29', timeIn: '18:00', durationMin: 50 },
      127,
      { date: '2026-11-30', timeIn: '07:30' },
    );
    expect(working?.lines[0]).toEqual({ figure: '18:50', note: 'dive #127 surfaced 29 Nov 2026 · 18:00 + 50 min' });
    expect(working?.result).toBe('18:50 → 07:30 = 12 h 40 min');
  });

  // Review of #108: the day a dive surfaced, not the day it went in — a night dive at 23:30 for
  // 50 minutes surfaced at 00:20 the next day.
  it('names the day the previous dive surfaced, past midnight', () => {
    const night = { date: '2026-11-29', timeIn: '23:30', durationMin: 50 };
    const sameMorning = surfaceIntervalWorking(night, 127, { date: '2026-11-30', timeIn: '07:30' });
    expect(sameMorning?.lines[0]).toEqual({ figure: '00:20', note: 'dive #127 surfaced · 23:30 + 50 min' });
    expect(sameMorning?.result).toBe('07:30 − 00:20 = 7 h 10 min');
    const nextNight = surfaceIntervalWorking(night, 127, { date: '2026-11-30', timeIn: '22:00' });
    expect(nextNight?.lines[0]?.note).toBe('dive #127 surfaced · 23:30 + 50 min');
  });

  it('says “the previous dive” when it has no number', () => {
    const working = surfaceIntervalWorking(previous, null, { date: '2026-11-30', timeIn: '10:05' });
    expect(working?.lines[0]?.note).toBe('the previous dive surfaced · 07:50 + 44 min');
  });

  it('is null when either dive has no time in', () => {
    expect(surfaceIntervalWorking({ ...previous, timeIn: null }, 128, { date: '2026-11-30', timeIn: '10:05' })).toBeNull();
    expect(surfaceIntervalWorking(previous, 128, { date: '2026-11-30', timeIn: null })).toBeNull();
  });
});

describe('gasUsedWorking', () => {
  it('multiplies the used pressure by the size for one cylinder', () => {
    expect(gasUsedWorking([tank()], 'metric', null)).toEqual({
      value: '1680 l',
      mark: '=',
      lines: [
        { figure: '140 bar', note: '200 → 60 bar' },
        { figure: '12 l', note: 'the cylinder’s size' },
      ],
      result: '140 bar × 12 l = 1680 l',
      notes: [],
    });
  });

  it('counts both cylinders of a twinset, and says so', () => {
    const working = gasUsedWorking([tank({ configuration: 'twinset' })], 'metric', null);
    expect(working?.result).toBe('140 bar × 12 l × 2 = 3360 l');
    expect(working?.notes).toEqual(['A twinset counts both cylinders: × 2.']);
  });

  it('lists each cylinder of a sidemount pair, then adds them up', () => {
    const working = gasUsedWorking([tank({ role: 'left' }), tank({ role: 'right', endBar: 80 })], 'metric', null);
    expect(working?.lines).toEqual([
      { figure: '1680 l', note: 'Left · 140 bar × 12 l' },
      { figure: '1440 l', note: 'Right · 120 bar × 12 l' },
    ]);
    expect(working?.result).toBe('1680 + 1440 = 3120 l');
  });

  it('leaves out a cylinder the total skipped', () => {
    const working = gasUsedWorking([tank(), tank({ role: 'deco', sizeL: 7, endBar: null })], 'metric', null);
    expect(working?.lines.map((line) => line.figure)).toEqual(['140 bar', '12 l']);
  });

  it('carries ≈ through an assumed size and says where it came from', () => {
    // Assumed the way the form assumes it (#44), so the size is named as the detail names it.
    const unsized = tank({ sizeL: null, material: null, workingBar: null });
    const working = gasUsedWorking([withAssumption(unsized, 'HR')], 'metric', 'usual in Croatia');
    expect(working?.mark).toBe('≈');
    expect(working?.lines[1]?.figure).toBe('≈ 12 l');
    expect(working?.result).toBe('140 bar × 12 l ≈ 1680 l');
    expect(working?.notes).toEqual([
      'The size is assumed: 12 l steel, usual in Croatia. Pick the cylinder you dived in Edit and the figure is exact.',
    ]);
  });

  it('is null where the total is void', () => {
    expect(gasUsedWorking([tank({ startBar: 60, endBar: 200 })], 'metric', null)).toBeNull();
    expect(gasUsedWorking([], 'metric', null)).toBeNull();
  });
});

describe('rmvWorking', () => {
  it('divides the gas by the pressure at the average depth and by the minutes', () => {
    expect(rmvWorking(gasDive(), 'metric', null)).toEqual({
      value: '14.8 l/min',
      mark: '=',
      lines: [
        { figure: '1680 l', note: 'gas used · 140 bar × 12 l' },
        { figure: '2.42 bar', note: 'at 14.2 m · 14.2 ÷ 10 + 1' },
        { figure: '47 min', note: 'duration' },
      ],
      result: '1680 ÷ 2.42 ÷ 47 = 14.8 l/min',
      notes: ['2.42 bar is the pressure at your average depth: 1 bar of air, and 1 bar for every 10 m of water.'],
    });
  });

  it('says “all cylinders” when several counted', () => {
    const working = rmvWorking(gasDive({ tanks: [tank({ role: 'left' }), tank({ role: 'right' })] }), 'metric', null);
    expect(working?.lines[0]).toEqual({ figure: '3360 l', note: 'gas used · all cylinders' });
  });

  // Review of #108: "all" only when every cylinder counted; a stage with no end pressure is left out.
  it('says how many cylinders it summed when one was left out', () => {
    const tanks = [tank(), tank({ role: 'deco', sizeL: 7, endBar: 150 }), tank({ role: 'stage', sizeL: 7, endBar: null })];
    expect(rmvWorking(gasDive({ tanks }), 'metric', null)?.lines[0]?.note).toBe('gas used · 2 of 3 cylinders');
    setActiveLanguage('cs');
    expect(rmvWorking(gasDive({ tanks }), 'metric', null)?.lines[0]?.note).toBe('spotřeba plynu · započtené láhve: 2/3');
  });

  it('is null without an average depth', () => {
    expect(rmvWorking(gasDive({ avgDepthM: null }), 'metric', null)).toBeNull();
  });

  it('writes Czech figures and words', () => {
    setActiveLanguage('cs');
    const working = rmvWorking(gasDive(), 'metric', null);
    expect(working?.lines[1]).toEqual({ figure: '2,42 bar', note: 'v průměrné hloubce 14,2 m · 14,2 ÷ 10 + 1' });
    expect(working?.result).toBe('1680 ÷ 2,42 ÷ 47 = 14,8 l/min');
  });
});

describe('modWorking', () => {
  it('finds the depth where the oxygen reaches 1.4 bar', () => {
    expect(modWorking(tank(), 'metric')).toEqual({
      value: '33.8 m',
      mark: '=',
      lines: [
        { figure: '32 %', note: 'oxygen · EAN32' },
        { figure: '4.38 bar', note: 'where it reaches 1.4 · 1.4 ÷ 0.32' },
      ],
      result: '(4.38 − 1) × 10 = 33.8 m',
      notes: [],
    });
  });

  it('works on air too', () => {
    expect(modWorking(tank({ o2Pct: 21 }), 'metric')?.result).toBe('(6.67 − 1) × 10 = 56.7 m');
  });

  it('never declines the mix’s name in Czech', () => {
    setActiveLanguage('cs');
    expect(modWorking(tank({ o2Pct: 21 }), 'metric')?.lines[0]?.note).toBe('kyslík · Vzduch');
  });

  it('is null without an oxygen figure', () => {
    expect(modWorking(tank({ o2Pct: null }), 'metric')).toBeNull();
  });

  // Review of #108: every operand printed at the precision that reproduces the next figure — a
  // half-percent mix's fraction has three places, or "1.4 ÷ 0.33" would not make 4.31.
  it('prints a half-percent mix’s fraction in full', () => {
    expect(modWorking(tank({ o2Pct: 32.5 }), 'metric')?.lines).toEqual([
      { figure: '32.5 %', note: 'oxygen · EAN32.5' },
      { figure: '4.31 bar', note: 'where it reaches 1.4 · 1.4 ÷ 0.325' },
    ]);
  });
});

describe('n2Working', () => {
  it('takes the oxygen and helium from a hundred', () => {
    expect(n2Working(tank())?.result).toBe('100 − 32 − 0 = 68 %');
    expect(n2Working(tank({ o2Pct: 21, hePct: 35 }))?.result).toBe('100 − 21 − 35 = 44 %');
  });

  it('prints the oxygen and helium the row’s percentage is made of', () => {
    expect(n2Working(tank({ o2Pct: 32.25 }))?.result).toBe('100 − 32.25 − 0 = 67.75 %');
  });

  it('is null on air, where the detail draws no N₂ row', () => {
    expect(n2Working(tank({ o2Pct: 21 }))).toBeNull();
  });
});

// Final review, #46: a dive typed in psi and feet, or imported with decimal pressures, is stored as
// unrounded SI — a sum must still print each figure at the precision the app shows it.
describe('figures from unrounded storage', () => {
  const PSI = 0.0689476;
  const FOOT = 0.3048;
  const imperialDive = gasDive({
    tanks: [tank({ startBar: 3000 * PSI, endBar: 500 * PSI, sizeL: 11.1, o2Pct: 21 })],
    avgDepthM: 47 * FOOT,
    durationMin: 47.333333333333336,
  });
  // Three places or more is noise everywhere but one: MOD's O₂ fraction carries up to four by
  // design (`1.4 ÷ 0.325`), so that one operand is taken out before the check (review of #108).
  const noisy = /\d[.,]\d{3,}/;
  const withoutFraction = (text: string) => text.replace(/÷ 0[.,]\d{1,4}$/, '÷ fraction');

  it('prints the used pressure, size, depth and minutes as the app shows them', () => {
    const gas = gasUsedWorking(imperialDive.tanks, 'imperial', null);
    expect(gas?.lines.map((line) => line.figure)).toEqual(['172 bar', '11.1 l']);
    expect(gas?.result.startsWith('172 bar × 11.1 l = 1913 l')).toBe(true);
    const perMinute = rmvWorking(imperialDive, 'imperial', null);
    expect(perMinute?.lines[1]).toEqual({ figure: '2.43 bar', note: 'at 14.3 m · 14.3 ÷ 10 + 1' });
    expect(perMinute?.result.startsWith('1913 ÷ 2.43 ÷ 47 = ')).toBe(true);
  });

  it('never prints a float’s noise anywhere in a sheet', () => {
    const sheets = [
      gasUsedWorking(imperialDive.tanks, 'imperial', null),
      rmvWorking(imperialDive, 'imperial', null),
      // The mix's name is the detail's own word for the gas (`formatGasMix`), so the sheet repeats
      // it as the Gas row prints it; a half-percent mix keeps its decimal there and here.
      modWorking(tank({ o2Pct: 32.5 }), 'imperial'),
      n2Working(tank({ o2Pct: 32.000000000000004, hePct: 0.1 + 0.2 })),
    ];
    for (const sheet of sheets) {
      const said = [...(sheet?.lines.flatMap((line) => [line.figure, line.note]) ?? []), sheet?.result ?? ''];
      expect(said.filter((text) => noisy.test(withoutFraction(text)))).toEqual([]);
    }
  });
});

// The sheet must never tell a diver a different number from the row they pressed: every result
// ends with exactly the value the detail prints for that row, in either unit system.
describe('ends with the row’s own value', () => {
  const rigs: Tank[][] = [
    [tank()],
    [tank({ configuration: 'twinset' })],
    [tank({ role: 'left' }), tank({ role: 'right', endBar: 80 })],
    [tank(), tank({ role: 'stage', sizeL: 11.1, startBar: 200, endBar: 120, o2Pct: 50 })],
    [tank({ sizeBasis: 'assumed', sizeL: 11.1 })],
    [tank({ o2Pct: 21 })],
    [tank({ o2Pct: 18, hePct: 45 })],
  ];
  const systems: UnitSystem[] = ['metric', 'imperial'];

  it.each(systems)('in %s', (units) => {
    for (const tanks of rigs) {
      const dive = gasDive({ tanks });
      const gas = gasUsedWorking(tanks, units, 'usual in Croatia');
      expect(gas?.value).toBe(formatGasUsed(gasUsedLitres(tanks), units));
      expect(gas?.result.endsWith(gas.value)).toBe(true);
      const perMinute = rmvWorking(dive, units, 'usual in Croatia');
      expect(perMinute?.value).toBe(formatRmv(rmv(dive), units));
      expect(perMinute?.result.endsWith(perMinute.value)).toBe(true);
      for (const one of tanks) {
        const depth = modWorking(one, units);
        expect(depth?.value).toBe(formatDepth(mod(one.o2Pct), units));
        expect(depth?.result.endsWith(depth.value)).toBe(true);
        const nitrogen = n2Working(one);
        if (nitrogen !== null) {
          expect(nitrogen.value).toBe(formatPercent(nitrogenPct(one.o2Pct, one.hePct)));
          expect(nitrogen.result.endsWith(nitrogen.value)).toBe(true);
        }
      }
    }
  });

  it('shows the metric sum and converts only its result in imperial', () => {
    expect(rmvWorking(gasDive(), 'imperial', null)?.result).toBe(
      `1680 ÷ 2.42 ÷ 47 = 14.8 l/min ≈ ${formatRmv(rmv(gasDive()), 'imperial')}`,
    );
    expect(modWorking(tank(), 'imperial')?.result).toBe(`(4.38 − 1) × 10 = 33.8 m ≈ ${formatDepth(mod(32), 'imperial')}`);
  });
});
