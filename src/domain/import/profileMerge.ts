import type { DivePatch } from '../../db/dives';
import { isBackGas, withoutAssumedSize } from '../cylinders';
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

export type SettingField = 'size' | 'workingBar' | 'mix';

/**
 * One setting the computer holds that the diver may take or refuse (#25 spec §3): gas `gas` of the
 * file, offered against the paired cylinder. `yours` says what the other pill is: the diver's own
 * value, the app's assumption, or *Leave empty*.
 */
export interface SettingOffer {
  gas: number;
  field: SettingField;
  yours: 'value' | 'assumed' | 'empty';
}

/** The key a refusal is remembered under. */
export const offerKey = (offer: Pick<SettingOffer, 'gas' | 'field'>): string =>
  `${offer.gas}:${offer.field}`;

/** What the diver chose: the pairing, and the offers set to *yours* / *Leave empty*. */
export interface MergeChoices {
  pairing: Pairing[];
  /** Offer keys the diver refused; every other offer takes the computer's (spec §3). */
  refused: ReadonlySet<string>;
}

const differs = <T>(yours: T | null, computer: T): 'value' | 'empty' | null =>
  yours === null ? 'empty' : yours === computer ? null : 'value';

/** The other side of the sidemount pair the cylinder at `index` belongs to, or -1 for none. */
export function sidemountPartner(tanks: readonly Tank[], index: number): number {
  const role = tanks[index]?.role;
  const other = role === 'left' ? 'right' : role === 'right' ? 'left' : null;
  return other === null ? -1 : tanks.findIndex((t, i) => i !== index && t.role === other);
}

/**
 * The settings of each file gas that are offered (#25 spec §3, §4), in gas order and then size,
 * working pressure, mix. A gas carries a setting when the file has a figure for it; a setting equal
 * to the cylinder's is not offered. An assumed cylinder is one unit (§10 #44): a single size offer
 * stands for size and working pressure together. A twinset is sized per cylinder, so a pair's size
 * from the file is never offered. An added cylinder has nothing, so every setting is an empty fill.
 *
 * **A sidemount pair's settings are offered once** (§6: the two sides share size, material and
 * gas), by the gas on whichever side was paired first in gas order. A gas paired with the other
 * side brings its measured pressures only: offered for it too, the page would draw the pair's rows
 * twice, and since `mergedPatch` writes an accepted setting to both sides, its write would undo a
 * refusal made on the first.
 */
export function settingOffers(
  tanks: readonly Tank[],
  gases: readonly Tank[],
  pairing: readonly Pairing[],
): SettingOffer[] {
  const offers: SettingOffer[] = [];
  gases.forEach((gas, g) => {
    const p = pairing[g];
    if (!p || p.kind === 'skip') return;
    const tank = p.kind === 'cylinder' ? tanks[p.index] : undefined;
    if (p.kind === 'cylinder' && !tank) return;
    if (p.kind === 'cylinder') {
      const partner = sidemountPartner(tanks, p.index);
      const partnerFirst = pairing.slice(0, g).some((q) => q.kind === 'cylinder' && q.index === partner);
      if (partner !== -1 && partnerFirst) return;
    }
    const add = (field: SettingField, yours: SettingOffer['yours'] | null): void => {
      if (yours !== null) offers.push({ gas: g, field, yours });
    };
    const sized = tank?.configuration !== 'twinset';
    const assumed = tank?.sizeBasis === 'assumed';
    if (sized && gas.sizeL !== null) {
      if (!tank) add('size', 'empty');
      else if (assumed) add('size', 'assumed');
      else if (tank.sizeBasis === 'not_specified') add('size', 'empty');
      else add('size', differs(tank.sizeL, gas.sizeL));
    }
    if (sized && !assumed && gas.workingBar !== null) {
      add('workingBar', tank ? differs(tank.workingBar, gas.workingBar) : 'empty');
    }
    if (gas.o2Pct !== null) {
      if (!tank || tank.o2Pct === null) add('mix', 'empty');
      else add('mix', sameMix(tank, gas) ? null : 'value');
    }
  });
  return offers;
}

/**
 * The role a cylinder added after `tanks` takes: the back gas while they hold none, else deco —
 * so attaching a file never leaves a dive without a back gas. Any added gas, not only gas 1: gas 1
 * may have been moved onto a cylinder of its own, or left out.
 */
export function addedRole(tanks: readonly Pick<Tank, 'role'>[]): 'back' | 'deco' {
  return tanks.some((t, i) => isBackGas(t, i)) ? 'deco' : 'back';
}

/** A cylinder that holds nothing: no size, working pressure, mix or pressure. An added one is
 * never given a material or a rig, so these are all it could hold. */
const holdsNothing = (t: Tank): boolean =>
  t.sizeL === null &&
  t.workingBar === null &&
  t.o2Pct === null &&
  t.hePct === null &&
  t.startBar === null &&
  t.endBar === null;

/** The cylinders once the file is on the dive, and where each gas's cylinder stands among them. */
export interface MergedCylinders {
  /** The dive's own cylinders, each with what its gas brings, then the added ones in gas order. */
  tanks: Tank[];
  /** Gas by gas, the index of its cylinder in `tanks`: null for a gas left out, and for an
   * addition that would hold nothing, which is not added. */
  at: (number | null)[];
}

/**
 * **The dive's cylinders with the file on them** (#25 spec §3, §4) — `mergedPatch`'s `tanks`, and
 * the one place that says where each gas's cylinder lands, so the page never re-counts it. A
 * setting is written only where it was offered and not refused. Pressures the gas carries replace
 * the paired cylinder's; a sidemount's accepted settings go to both sides, its pressures to the
 * paired one. A gas set to *Add as a new cylinder* is appended, in gas order, with `addedRole` —
 * **unless it would hold nothing** (review ruling R12): no pressure measured and every setting
 * refused or absent, which would store a blank cylinder the diver had said nothing about.
 */
export function mergedCylinders(
  tanks: readonly Tank[],
  gases: readonly Tank[],
  choices: MergeChoices,
): MergedCylinders {
  const offered = settingOffers(tanks, gases, choices.pairing);
  const merged = tanks.map((t) => ({ ...t }));
  const at = gases.map((gas, g): number | null => {
    const p = choices.pairing[g];
    if (!p || p.kind === 'skip') return null;
    const accepted = (field: SettingField): boolean =>
      offered.some((o) => o.gas === g && o.field === field) &&
      !choices.refused.has(offerKey({ gas: g, field }));
    const settings = (t: Tank): Tank => {
      let out = t;
      if (accepted('size')) {
        const wasAssumed = out.sizeBasis === 'assumed';
        out = { ...withoutAssumedSize(out), sizeL: gas.sizeL, sizeBasis: null };
        if (wasAssumed) out.workingBar = gas.workingBar;
      }
      if (accepted('workingBar')) out = { ...out, workingBar: gas.workingBar };
      if (accepted('mix')) out = { ...out, o2Pct: gas.o2Pct, hePct: gas.hePct };
      return out;
    };
    const pressures = (t: Tank): Tank => ({
      ...t,
      startBar: gas.startBar ?? t.startBar,
      endBar: gas.endBar ?? t.endBar,
    });

    if (p.kind === 'cylinder') {
      const paired = merged[p.index];
      if (!paired) return null;
      merged[p.index] = pressures(settings(paired));
      const partner = sidemountPartner(merged, p.index);
      const other = merged[partner];
      if (other) merged[partner] = settings(other);
      return p.index;
    }
    const blank: Tank = {
      role: addedRole(merged),
      material: null,
      configuration: null,
      sizeL: null,
      workingBar: null,
      o2Pct: null,
      hePct: null,
      startBar: null,
      endBar: null,
      sizeBasis: null,
    };
    const added = pressures(settings(blank));
    if (holdsNothing(added)) return null;
    return merged.push(added) - 1;
  });
  return { tanks: merged, at };
}

/**
 * The patch that attaches the file's dive to the one the diver logged (#25 spec §3, §4): the
 * measured fields the file carries, the full `tanks` array (`mergedCylinders`), and the import
 * identity — nothing else, so the site, buddy, notes and gear stay as they are.
 */
export function mergedPatch(
  dive: Dive,
  imported: ImportedDive,
  source: string,
  choices: MergeChoices,
): DivePatch {
  const patch: Record<string, unknown> = {};
  for (const field of MEASURED_FIELDS) {
    const value = imported.dive[field];
    if (value !== null && value !== undefined) patch[field] = value;
  }
  patch.tanks = mergedCylinders(dive.tanks, imported.dive.tanks ?? [], choices).tanks;
  patch.importSource = source;
  patch.importId = imported.importId;
  patch.importDevice = imported.dive.importDevice ?? null;
  return patch as DivePatch;
}
