import { usedBar } from './derived';
import { isRecordedTank } from './diveFormSchema';
import {
  TANK_ROLE_VALUES,
  type SizeBasis,
  type Tank,
  type TankMaterial,
  type TankRole,
} from './types';

/** The cylinders a diver names rather than measures. */
export type NamedCylinderKey = '10' | '12' | '15' | 'AL80' | 'AL40' | '7';

export interface NamedSpec {
  sizeL: number;
  material: TankMaterial;
  workingBar: number | null;
}

const NAMED: Record<NamedCylinderKey, NamedSpec> = {
  '10': { sizeL: 10, material: 'steel', workingBar: null },
  '12': { sizeL: 12, material: 'steel', workingBar: null },
  '15': { sizeL: 15, material: 'steel', workingBar: null },
  AL80: { sizeL: 11.1, material: 'alu', workingBar: 207 },
  AL40: { sizeL: 5.7, material: 'alu', workingBar: 207 },
  '7': { sizeL: 7, material: 'steel', workingBar: null },
};

export function namedCylinder(key: NamedCylinderKey): NamedSpec {
  return { ...NAMED[key] };
}

export const BACK_GAS_SIZES: readonly NamedCylinderKey[] = ['10', '12', '15', 'AL80'];
export const STAGE_SIZES: readonly NamedCylinderKey[] = ['AL40', 'AL80', '7'];

const NAME_TOLERANCE_L = 0.05;

/**
 * The name a cylinder goes by, or null. Size within 0.05 l; aluminium keys need `alu`, steel
 * keys accept `steel` or an unrecorded material. Working pressure plays no part.
 */
export function cylinderName(tank: Pick<Tank, 'sizeL' | 'material'>): NamedCylinderKey | null {
  const { sizeL, material } = tank;
  if (typeof sizeL !== 'number' || !Number.isFinite(sizeL)) return null;
  for (const key of Object.keys(NAMED) as NamedCylinderKey[]) {
    const spec = NAMED[key];
    if (Math.abs(sizeL - spec.sizeL) > NAME_TOLERANCE_L) continue;
    if (spec.material === 'alu' ? material === 'alu' : material === 'steel' || material === null)
      return key;
  }
  return null;
}

/** Countries where rental cylinders are usually aluminium 80s (issue #44). ISO 3166-1 alpha-2. */
export const ALU_RENTAL_COUNTRIES: ReadonlySet<string> = new Set([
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
]);

/** The back-gas cylinder assumed for a dive in `country`: an AL80 where those are rented, else a 12 l steel. */
export function assumedCylinder(country: string | null): NamedCylinderKey {
  const code = (country ?? '').trim().toUpperCase();
  return ALU_RENTAL_COUNTRIES.has(code) ? 'AL80' : '12';
}

/** The three kinds of gas the dive form offers as chips, in the order it draws them. */
export const GAS_KINDS = ['air', 'nitrox', 'trimix'] as const;
export type GasKind = (typeof GAS_KINDS)[number];

/**
 * Which gas chip a mix reads as (#44): helium above 0 is trimix, 21 % oxygen with no helium is
 * air, any other oxygen figure is nitrox, and no oxygen figure chooses nothing.
 */
export function gasKind(o2Pct: number | null, hePct: number | null): GasKind | null {
  if (hePct !== null && hePct > 0) return 'trimix';
  if (o2Pct === null) return null;
  return o2Pct === 21 ? 'air' : 'nitrox';
}

const KNOWN_ROLES: ReadonlySet<unknown> = new Set(TANK_ROLE_VALUES);

/**
 * Back gas: role back, left or right, or the first cylinder when its role is none or one this
 * build does not know — so a row a newer build wrote shows as the back gas instead of vanishing,
 * its word kept as stored (§10 store-and-flag). Takes the form's raw cylinders too.
 */
export function isBackGas(tank: { readonly role?: unknown }, index: number): boolean {
  const role = tank.role;
  if (!KNOWN_ROLES.has(role)) return index === 0;
  return role === 'back' || role === 'left' || role === 'right';
}

/**
 * The back gas the form puts first when its cylinders hold none (#44): on air for a new dive,
 * the form's default; with nothing at all for an edit, so opening and saving a stored dive
 * writes nothing it did not hold.
 */
export function blankBackGas(mode: 'create' | 'edit'): Tank {
  return {
    role: 'back',
    material: null,
    configuration: null,
    sizeL: null,
    workingBar: null,
    o2Pct: mode === 'create' ? 21 : null,
    hePct: null,
    startBar: null,
    endBar: null,
    sizeBasis: null,
  };
}

/**
 * `tanks` with a back gas: as they are when one of them is back gas, else `blank` put first. The
 * dive form's *Gas & cylinders* group is drawn from the back gas, so a list without one — a
 * previous dive that recorded none, a dive stored with only a deco — would offer nothing to fill.
 */
export function withBackGas<T extends { readonly role?: unknown }>(
  tanks: readonly T[],
  blank: T,
): T[] {
  return tanks.some((tank, index) => isBackGas(tank, index)) ? [...tanks] : [blank, ...tanks];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function toTank(entry: Record<string, unknown>): Tank {
  // Tokens are kept as stored, known or not: a newer build may have written one this one lacks.
  // The entry is spread first so a key a newer build added survives a read.
  return {
    ...entry,
    role: str(entry.role) as TankRole | null,
    material: str(entry.material) as Tank['material'],
    configuration: str(entry.configuration) as Tank['configuration'],
    sizeL: num(entry.sizeL),
    workingBar: num(entry.workingBar),
    o2Pct: num(entry.o2Pct),
    hePct: num(entry.hePct),
    startBar: num(entry.startBar),
    endBar: num(entry.endBar),
    sizeBasis: str(entry.sizeBasis) as SizeBasis | null,
  };
}

/**
 * A stored `tanks` value as the current shape: missing keys null, a legacy sidemount entry
 * split into a left and a right cylinder (both keeping the pressures, so gas used stays the
 * same), and the first entry given the back role when it has none. Not an array reads as none.
 */
export function normalizeTanks(raw: unknown): Tank[] {
  if (!Array.isArray(raw)) return [];
  const out: Tank[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const tank = toTank(entry as Record<string, unknown>);
    if (tank.configuration === 'sidemount') {
      out.push(
        { ...tank, role: 'left', configuration: 'single' },
        { ...tank, role: 'right', configuration: 'single' },
      );
    } else {
      out.push(tank);
    }
  }
  const first = out[0];
  if (first && first.role === null) out[0] = { ...first, role: 'back' };
  return out;
}

/** Whether a cylinder whose size the app assumed contributed to gas used. */
export function usesAssumedSize(tanks: readonly Tank[]): boolean {
  return tanks.some(
    (tank) => tank.sizeBasis === 'assumed' && usedBar(tank) !== null && (tank.sizeL ?? 0) > 0,
  );
}

/** `tank` with the size `country`'s usual rental cylinder has, marked as assumed. */
export function withAssumption(tank: Tank, country: string | null): Tank {
  return { ...tank, ...namedCylinder(assumedCylinder(country)), sizeBasis: 'assumed' };
}

/** An assumed cylinder with its assumed size taken off; any other cylinder, unchanged. */
export function withoutAssumedSize(tank: Tank): Tank {
  if (tank.sizeBasis !== 'assumed') return tank;
  return { ...tank, sizeL: null, material: null, workingBar: null, sizeBasis: null };
}

/**
 * Whether the form may write an assumption into this cylinder. Create: a back-gas cylinder
 * the diver has said nothing about — no size, material or working pressure, and no answer —
 * or one already assumed. Edit: only one already assumed, so opening an old dive never invents
 * a size for it. A cylinder that recorded anything is never assumed over.
 */
export function isAssumptionEligible(tank: Tank, index: number, mode: 'create' | 'edit'): boolean {
  if (!isBackGas(tank, index)) return false;
  if (tank.sizeBasis === 'assumed') return true;
  const unsaid = tank.sizeL === null && tank.material === null && tank.workingBar === null;
  return mode === 'create' && unsaid && tank.sizeBasis === null;
}

/**
 * The form's cylinders as they are saved: an assumption with no pressure beside it is dropped
 * (nothing was measured, so there is nothing to compute from), then a cylinder that records
 * nothing is dropped. The defaults alone record nothing — except that a back gas on air is kept
 * beside another cylinder that is (R13): it is what the diver breathed, and without it a deco
 * would read as the dive's only gas. A back gas with no gas at all is still dropped.
 */
export function finalizeTanks(tanks: readonly Tank[]): Tank[] {
  const stripped = tanks.map((tank) =>
    tank.sizeBasis === 'assumed' && tank.startBar === null && tank.endBar === null
      ? withoutAssumedSize(tank)
      : tank,
  );
  const recorded = stripped.map(isRecordedTank);
  if (!recorded.includes(true)) return [];
  return stripped.filter(
    (tank, index) => recorded[index] || (isBackGas(tank, index) && tank.o2Pct === 21),
  );
}
