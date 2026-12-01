import { dive } from '../diveFixture';
import { type Tank } from '../types';
import {
  MEASURED_FIELDS,
  measuredChanges,
  movePairing,
  proposePairing,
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
