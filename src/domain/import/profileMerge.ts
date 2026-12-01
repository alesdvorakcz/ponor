import { isBackGas } from '../cylinders';
import { type Dive, type Tank } from '../types';
import { type ImportedDive } from './types';

/**
 * The dive fields a computer's file can measure, in the order the attach screen's board lists
 * them (issue #25): the date first, because a different date is the one that moves the dive in
 * the logbook, then the fields as the dive detail reads them.
 */
export const MEASURED_FIELDS = [
  'date',
  'timeIn',
  'maxDepthM',
  'durationMin',
  'avgDepthM',
  'waterTempC',
] as const;
export type MeasuredField = (typeof MEASURED_FIELDS)[number];

/** One row of the board: what the diver wrote, and what the computer measured instead. */
export interface MeasuredChange {
  field: MeasuredField;
  /** `fill` when the diver left the field empty, so nothing of theirs is replaced. */
  kind: 'change' | 'fill';
  yours: string | number | null;
  computer: string | number;
}

/**
 * What the file measured that differs from the dive the diver logged by hand (#25): one entry
 * per field the file carries whose value is not strictly equal to the dive's, in
 * `MEASURED_FIELDS` order. A field the file leaves null is never listed — a file cannot clear
 * what the diver wrote. Equality is strict here; whether two values look the same at display
 * precision is the screen's call.
 */
export function measuredChanges(dive: Dive, file: ImportedDive['dive']): MeasuredChange[] {
  const changes: MeasuredChange[] = [];
  for (const field of MEASURED_FIELDS) {
    const computer = file[field];
    if (computer === null || computer === undefined) continue;
    const yours = dive[field];
    if (yours === computer) continue;
    changes.push({ field, kind: yours === null ? 'fill' : 'change', yours, computer });
  }
  return changes;
}

/**
 * What becomes of one gas in the file (#25 spec §4): it is the dive's cylinder at `index`, a
 * new cylinder added to the dive, or left out.
 */
export type Pairing = { kind: 'cylinder'; index: number } | { kind: 'add' } | { kind: 'skip' };

const sameMix = (a: Tank, b: Tank): boolean =>
  a.o2Pct !== null && b.o2Pct !== null && a.o2Pct === b.o2Pct && (a.hePct ?? 0) === (b.hePct ?? 0);

const EXTRA_ROLES: ReadonlySet<unknown> = new Set(['stage', 'deco', 'bailout']);

/**
 * Which of the dive's cylinders each gas in the file is (#25 spec §4), proposed for the diver to
 * correct. `tanks` is the dive's cylinders, already normalised; `gases` is what the importer read,
 * gas 1 first. One `Pairing` per gas.
 *
 * Gas 1 is the back gas: the first back-gas cylinder (`isBackGas`), else `add`. Each later gas, in
 * order, takes the first still-unpaired cylinder of the same mix that is (a) the other half of a
 * sidemount pair whose partner is already paired, else (b) a stage, deco or bailout cylinder;
 * else it is skipped. A cylinder is paired at most once, and a mix with no oxygen figure never
 * matches (the same oxygen with a different helium is a different gas).
 */
export function proposePairing(tanks: readonly Tank[], gases: readonly Tank[]): Pairing[] {
  const taken = new Set<number>();
  return gases.map((gas, g): Pairing => {
    if (g === 0) {
      const index = tanks.findIndex((tank, i) => isBackGas(tank, i));
      if (index === -1) return { kind: 'add' };
      taken.add(index);
      return { kind: 'cylinder', index };
    }
    const partnerOf = (i: number): boolean => {
      const role = tanks[i]?.role;
      const other = role === 'left' ? 'right' : role === 'right' ? 'left' : null;
      return (
        other !== null && tanks.some((t, j) => j !== i && taken.has(j) && t.role === other)
      );
    };
    const fits = (i: number, accepts: (i: number) => boolean): boolean =>
      !taken.has(i) && sameMix(tanks[i] as Tank, gas) && accepts(i);
    let index = tanks.findIndex((_, i) => fits(i, partnerOf));
    if (index === -1) index = tanks.findIndex((t, i) => fits(i, () => EXTRA_ROLES.has(t.role)));
    if (index === -1) return { kind: 'skip' };
    taken.add(index);
    return { kind: 'cylinder', index };
  });
}

/**
 * The diver's correction (#25): gas `gas` now goes to `to`. A cylinder is paired at most once, so
 * any other gas that held the cylinder `to` names is let go to `skip`; `add` and `skip` can be
 * chosen by any number of gases.
 */
export function movePairing(pairing: readonly Pairing[], gas: number, to: Pairing): Pairing[] {
  return pairing.map((p, g): Pairing => {
    if (g === gas) return to;
    if (to.kind === 'cylinder' && p.kind === 'cylinder' && p.index === to.index) {
      return { kind: 'skip' };
    }
    return p;
  });
}
