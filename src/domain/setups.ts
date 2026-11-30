import { cylinderName, isBackGas, namedCylinder, normalizeTanks } from './cylinders';
import { compareDiveOrder, type DiveOrdering } from './diveNumber';
import type { Dive, Tank } from './types';

/**
 * A recent setup (#44): the cylinders and gas a diver has used, learned from their own logged
 * dives. The tanks hold role, configuration, the picked spec and the gas; pressures are null and
 * `sizeBasis` is null, so a setup never says what was left in a cylinder or what was assumed.
 */
export interface Setup {
  readonly key: string;
  readonly tanks: readonly Tank[];
}

/** The most setups the form offers. */
export const SETUP_LIMIT = 3;

const roleOf = (tank: Tank): string => tank.role ?? '';
const heOf = (tank: Tank): number | null => (tank.hePct !== null && tank.hePct > 0 ? tank.hePct : null);

/** The picked spec: a named cylinder's own figures, else the stored ones; none when assumed. */
function pickedSpec(tank: Tank): Pick<Tank, 'sizeL' | 'material' | 'workingBar'> {
  const none = { sizeL: null, material: null, workingBar: null };
  if (tank.sizeBasis === 'assumed' || tank.sizeL === null) return none;
  const name = cylinderName(tank);
  if (name !== null) return namedCylinder(name);
  return { sizeL: tank.sizeL, material: tank.material, workingBar: tank.workingBar };
}

/**
 * One cylinder as a setup holds it. A back gas with no oxygen figure reads as air, the form's
 * default (`isBlankDefault` reads it the same way), so air stored as null and as 21 % make one
 * setup, and a tap never writes `o2Pct: null` over the form's Air. Other cylinders have no
 * default gas, so theirs stays as stored.
 */
function setupTank(tank: Tank, index: number): Tank {
  return {
    ...tank,
    ...pickedSpec(tank),
    o2Pct: tank.o2Pct ?? (isBackGas(tank, index) ? 21 : null),
    hePct: heOf(tank),
    startBar: null,
    endBar: null,
    sizeBasis: null,
  };
}

function tankKey(tank: Tank): string {
  const name = cylinderName(tank);
  const figures = name ?? `${tank.sizeL ?? ''}/${tank.material ?? ''}/${tank.workingBar ?? ''}`;
  const size = tank.sizeL === null ? '' : figures;
  return [roleOf(tank), tank.configuration ?? 'single', size, tank.o2Pct ?? '', tank.hePct ?? ''].join('|');
}

/** One back cylinder on air with no picked size: what a form with nothing said holds. */
function isBlankDefault(tanks: readonly Tank[]): boolean {
  const [only] = tanks;
  if (tanks.length !== 1 || only === undefined) return false;
  const quiet = only.sizeL === null && only.hePct === null;
  const air = only.o2Pct === null || only.o2Pct === 21;
  const single = only.configuration === null || only.configuration === 'single';
  return quiet && air && single && isBackGas(only, 0) && roleOf(only) !== 'left' && roleOf(only) !== 'right';
}

/**
 * The setup a set of cylinders makes, or null for none recorded and for the blank default. An
 * assumed size is no evidence of a size, and pressures and *Not specified* take no part in what
 * a setup is. The key is built from each cylinder's role, configuration, name (or figures for
 * one no one names) and gas, in order.
 */
export function setupOf(tanks: readonly Tank[]): Setup | null {
  const made = normalizeTanks(tanks).map((tank, index) => setupTank(tank, index));
  if (made.length === 0 || isBlankDefault(made)) return null;
  return { key: made.map(tankKey).join(';'), tanks: made };
}

type SetupDive = Pick<Dive, 'status' | 'tanks'> & DiveOrdering;

/**
 * The setups of the diver's logged dives, most used first (ties go to the one used most
 * recently), at most `limit`, without the setup `current` already makes. Planned dives are no
 * evidence of what was dived.
 */
export function recentSetups(
  dives: readonly SetupDive[],
  current: readonly Tank[],
  limit = SETUP_LIMIT,
): Setup[] {
  return offeredSetups(rankSetups(dives), current, limit);
}

/**
 * Every setup of the diver's logged dives, in `recentSetups`' order — the part that reads every
 * dive, so the form can memoise it on the dive list rather than redo it on every keystroke.
 */
export function rankSetups(dives: readonly SetupDive[]): Setup[] {
  const seen = new Map<string, { setup: Setup; count: number; latest: SetupDive }>();
  for (const dive of dives) {
    if (dive.status !== 'logged') continue;
    const setup = setupOf(dive.tanks);
    if (setup === null) continue;
    const entry = seen.get(setup.key);
    if (entry === undefined) seen.set(setup.key, { setup, count: 1, latest: dive });
    else {
      entry.count += 1;
      if (compareDiveOrder(dive, entry.latest) > 0) entry.latest = dive;
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.count - a.count || compareDiveOrder(b.latest, a.latest))
    .map((entry) => entry.setup);
}

/** `ranked` (`rankSetups`) without the setup `current` already makes, at most `limit`. */
export function offeredSetups(
  ranked: readonly Setup[],
  current: readonly Tank[],
  limit = SETUP_LIMIT,
): Setup[] {
  const skip = setupOf(current)?.key;
  return ranked.filter((setup) => setup.key !== skip).slice(0, limit);
}

/**
 * `current` as `setup` has it: the setup's cylinders, each keeping the pressures typed on the
 * cylinder of the same role (back to back, left to left, extras in order within their role).
 * A back-gas cylinder with no picked size has no basis, so the form's assumption may fill it,
 * unless the cylinder it replaces was assumed, which it stays.
 */
export function applySetup(current: readonly Tank[], setup: Setup): Tank[] {
  const pools = new Map<string, Tank[]>();
  current.forEach((tank, index) => {
    const role = tank.role ?? (index === 0 ? 'back' : '');
    pools.set(role, [...(pools.get(role) ?? []), tank]);
  });
  return setup.tanks.map((tank, index) => {
    const role = tank.role ?? (index === 0 ? 'back' : '');
    const was = pools.get(role)?.shift();
    const keepsAssumed = was?.sizeBasis === 'assumed' && tank.sizeL === null && isBackGas(tank, index);
    return {
      ...tank,
      startBar: was?.startBar ?? null,
      endBar: was?.endBar ?? null,
      sizeBasis: keepsAssumed ? 'assumed' : null,
    };
  });
}
