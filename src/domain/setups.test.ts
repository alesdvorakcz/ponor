import { applySetup, recentSetups, setupOf } from './setups';
import type { Dive, Tank } from './types';

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: 'back', sizeBasis: null, material: 'steel', configuration: 'single', sizeL: 12,
  workingBar: null, o2Pct: 21, hePct: null, startBar: 200, endBar: 50, ...over,
});

let serial = 0;
const dive = (tanks: Tank[], over: Partial<Dive> = {}): Dive => {
  serial += 1;
  return {
    id: `dive-${serial}`, status: 'logged', date: '2026-08-01', timeIn: null, manualOrder: null,
    createdAt: `2026-08-01T00:00:0${serial % 10}Z`, tanks, ...over,
  } as Dive;
};

const al80 = (over: Partial<Tank> = {}) =>
  tank({ sizeL: 11.1, material: 'alu', workingBar: 207, o2Pct: 32, ...over });
const decoTank = (over: Partial<Tank> = {}) =>
  tank({ role: 'deco', sizeL: 7, o2Pct: 50, startBar: null, endBar: null, ...over });
const logged = (tanks: Tank[], date: string) => dive(tanks, { date });

describe('recentSetups', () => {
  it('ranks setups by how many dives used them, then by the latest', () => {
    const dives = [
      logged([al80()], '2026-08-01'),
      logged([tank()], '2026-08-02'),
      logged([tank()], '2026-08-03'),
      logged([al80()], '2026-08-04'),
      logged([tank({ o2Pct: 36 })], '2026-08-05'),
      logged([tank({ o2Pct: 40 })], '2026-08-06'),
    ];
    const keys = recentSetups(dives, [], 5).map((setup) => setup.tanks[0]?.o2Pct);
    // 12 l air and AL80 each have two; AL80 is the more recent. Then the single-use ones, newest first.
    expect(keys).toEqual([32, 21, 40, 36]);
  });

  it('ignores pressures, assumed sizes and not specified when telling setups apart', () => {
    const dives = [
      logged([tank({ startBar: 210, endBar: 40 })], '2026-08-01'),
      logged([tank({ startBar: null, endBar: null })], '2026-08-02'),
      logged([tank({ sizeBasis: 'not_specified' })], '2026-08-03'),
    ];
    expect(recentSetups(dives, [])).toHaveLength(1);
    // An assumed size is no size: the gas alone, which on air is the blank default.
    const assumed = tank({ sizeBasis: 'assumed', o2Pct: 32 });
    const bare = tank({ sizeL: null, material: null, o2Pct: 32 });
    expect(setupOf([assumed])?.key).toBe(setupOf([bare])?.key);
    expect(setupOf([tank({ sizeBasis: 'assumed', o2Pct: 21 })])).toBeNull();
  });

  it('counts an imported 12 l and a picked 12 l steel as one setup', () => {
    const imported = tank({ material: null, workingBar: 232 });
    const picked = tank({ material: 'steel', workingBar: null });
    expect(setupOf([imported])?.key).toBe(setupOf([picked])?.key);
    expect(setupOf([imported])?.tanks[0]).toMatchObject({ sizeL: 12, material: 'steel', workingBar: null });
    expect(setupOf([tank({ sizeL: 11 })])?.tanks[0]).toMatchObject({ sizeL: 11, material: 'steel' });
  });

  // A back gas with no oxygen figure and one on 21 % are both air — the form's default — so they
  // must not be two chips, one of which would write `o2Pct: null` over the form's Air.
  it('reads a back gas with no oxygen figure as air, one setup with the one on 21 %', () => {
    const dives = [
      logged([tank({ o2Pct: null })], '2026-08-01'),
      logged([tank({ o2Pct: 21 })], '2026-08-02'),
    ];
    const offered = recentSetups(dives, []);
    expect(offered).toHaveLength(1);
    const [applied] = applySetup([tank({ o2Pct: 32, startBar: 200 })], offered[0]!);
    expect(applied).toMatchObject({ sizeL: 12, o2Pct: 21, startBar: 200 });
    // A deco with no gas said is not given air: only the back gas has a default.
    expect(setupOf([tank(), decoTank({ o2Pct: null })])?.tanks[1]?.o2Pct).toBeNull();
  });

  it('leaves out the current setup and the blank default, and returns three at most', () => {
    const blank = tank({ sizeL: null, material: null, workingBar: null });
    const dives = [
      logged([blank], '2026-08-01'),
      logged([tank({ o2Pct: 28 })], '2026-08-02'),
      logged([tank({ o2Pct: 30 })], '2026-08-03'),
      logged([tank({ o2Pct: 32 })], '2026-08-04'),
      logged([tank({ o2Pct: 34 })], '2026-08-05'),
      logged([tank({ o2Pct: 36 })], '2026-08-06'),
    ];
    const offered = recentSetups(dives, [tank({ o2Pct: 36 })]);
    expect(offered.map((setup) => setup.tanks[0]?.o2Pct)).toEqual([34, 32, 30]);
    expect(offered.every((setup) => setup.tanks.every((one) => one.startBar === null))).toBe(true);
    expect(recentSetups(dives, [], 2)).toHaveLength(2);
  });

  it('reads a dive written before diving as evidence, like any other', () => {
    const ahead = dive([al80()], { date: '2099-01-01' });
    expect(recentSetups([ahead], []).map((setup) => setup.key)).toEqual([setupOf([al80()])?.key]);
  });
});

describe('applySetup', () => {
  it('keeps a typed pressure on the cylinder of the same role', () => {
    const setup = setupOf([al80(), decoTank()]) as NonNullable<ReturnType<typeof setupOf>>;
    const current = [tank({ startBar: 200, endBar: 60 }), decoTank({ startBar: 150, endBar: 90 })];
    const applied = applySetup(current, setup);
    expect(applied.map((one) => [one.role, one.sizeL, one.startBar, one.endBar])).toEqual([
      ['back', 11.1, 200, 60],
      ['deco', 7, 150, 90],
    ]);
    expect(applied.every((one) => one.sizeBasis === null)).toBe(true);
  });

  it('drops the pressures of a cylinder the setup removes', () => {
    const setup = setupOf([al80()]) as NonNullable<ReturnType<typeof setupOf>>;
    const current = [tank({ startBar: 200, endBar: 60 }), decoTank({ startBar: 150, endBar: 90 })];
    const applied = applySetup(current, setup);
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ startBar: 200, endBar: 60 });
  });

  // Review of #89, finding 1: the back gas is one pool whatever its rig, so a tap that turns a
  // single into a sidemount pair (or back) keeps the gauge readings already typed.
  it('carries the back gas’s typed pressures across a change of rig', () => {
    const pair = setupOf([al80({ role: 'left' }), al80({ role: 'right' })]) as NonNullable<ReturnType<typeof setupOf>>;
    const single = setupOf([al80()]) as NonNullable<ReturnType<typeof setupOf>>;
    const toPair = applySetup([tank({ startBar: 190, endBar: 80 })], pair);
    expect(toPair.map((one) => [one.role, one.startBar, one.endBar])).toEqual([
      ['left', 190, 80],
      ['right', null, null],
    ]);
    const sides = [tank({ role: 'left', startBar: 190, endBar: 80 }), tank({ role: 'right', startBar: 180, endBar: 70 })];
    expect(applySetup(sides, single).map((one) => [one.role, one.startBar, one.endBar])).toEqual([['back', 190, 80]]);
    expect(applySetup(sides, pair).map((one) => [one.role, one.startBar, one.endBar])).toEqual([
      ['left', 190, 80],
      ['right', 180, 70],
    ]);
  });

  // Review of #89, finding 4: a setup that names no size over an assumed back gas keeps the
  // assumption whole — the size with its mark — so an edit, where nothing refills it, never
  // saves an assumed cylinder with no size.
  it('keeps an assumed back gas, size and mark, when the setup names no size', () => {
    const unsized = setupOf([tank({ sizeL: null, material: null, o2Pct: 32 })]) as NonNullable<ReturnType<typeof setupOf>>;
    const assumed = al80({ o2Pct: 21, sizeBasis: 'assumed', startBar: 200, endBar: 50 });
    expect(applySetup([assumed], unsized)[0]).toMatchObject({
      sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: 'assumed', o2Pct: 32, startBar: 200, endBar: 50,
    });
    // A back gas the diver sized is not an assumption to keep: the setup's no size stands.
    expect(applySetup([tank()], unsized)[0]).toMatchObject({ sizeL: null, sizeBasis: null });
    // Both sides of a size-less pair take the assumed size, so the pair shares one size.
    const unsizedPair = setupOf([
      tank({ role: 'left', sizeL: null, material: null }),
      tank({ role: 'right', sizeL: null, material: null }),
    ]) as NonNullable<ReturnType<typeof setupOf>>;
    expect(applySetup([assumed], unsizedPair).map((one) => [one.role, one.sizeL, one.sizeBasis])).toEqual([
      ['left', 11.1, 'assumed'],
      ['right', 11.1, 'assumed'],
    ]);
  });
});
