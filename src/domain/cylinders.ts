import { usedBar } from "./derived";
import type { SizeBasis, Tank, TankMaterial, TankRole } from "./types";

/** The cylinders a diver names rather than measures. */
export type NamedCylinderKey = "10" | "12" | "15" | "AL80" | "AL40" | "7";

export interface NamedSpec {
  sizeL: number;
  material: TankMaterial;
  workingBar: number | null;
}

const NAMED: Record<NamedCylinderKey, NamedSpec> = {
  "10": { sizeL: 10, material: "steel", workingBar: null },
  "12": { sizeL: 12, material: "steel", workingBar: null },
  "15": { sizeL: 15, material: "steel", workingBar: null },
  AL80: { sizeL: 11.1, material: "alu", workingBar: 207 },
  AL40: { sizeL: 5.7, material: "alu", workingBar: 207 },
  "7": { sizeL: 7, material: "steel", workingBar: null },
};

export function namedCylinder(key: NamedCylinderKey): NamedSpec {
  return { ...NAMED[key] };
}

export const BACK_GAS_SIZES: readonly NamedCylinderKey[] = [
  "10",
  "12",
  "15",
  "AL80",
];
export const STAGE_SIZES: readonly NamedCylinderKey[] = ["AL40", "AL80", "7"];

const NAME_TOLERANCE_L = 0.05;

/**
 * The name a cylinder goes by, or null. Size within 0.05 l; aluminium keys need `alu`, steel
 * keys accept `steel` or an unrecorded material. Working pressure plays no part.
 */
export function cylinderName(
  tank: Pick<Tank, "sizeL" | "material">,
): NamedCylinderKey | null {
  const { sizeL, material } = tank;
  if (typeof sizeL !== "number" || !Number.isFinite(sizeL)) return null;
  for (const key of Object.keys(NAMED) as NamedCylinderKey[]) {
    const spec = NAMED[key];
    if (Math.abs(sizeL - spec.sizeL) > NAME_TOLERANCE_L) continue;
    if (
      spec.material === "alu"
        ? material === "alu"
        : material === "steel" || material === null
    )
      return key;
  }
  return null;
}

/** Countries where rental cylinders are usually aluminium 80s (issue #44). ISO 3166-1 alpha-2. */
export const ALU_RENTAL_COUNTRIES: ReadonlySet<string> = new Set([
  "EG",
  "SD",
  "JO",
  "SA",
  "MX",
  "BS",
  "KY",
  "BZ",
  "HN",
  "CU",
  "DO",
  "JM",
  "BB",
  "BQ",
  "CW",
  "AW",
  "TC",
  "VG",
  "VI",
  "PR",
  "LC",
  "GD",
  "DM",
  "AG",
  "KN",
  "VC",
  "TT",
  "MQ",
  "GP",
  "US",
  "TH",
  "ID",
  "PH",
  "MY",
  "MV",
]);

/** The back-gas cylinder assumed for a dive in `country`: an AL80 where those are rented, else a 12 l steel. */
export function assumedCylinder(country: string | null): NamedCylinderKey {
  const code = (country ?? "").trim().toUpperCase();
  return ALU_RENTAL_COUNTRIES.has(code) ? "AL80" : "12";
}

/** Back gas: role back, left or right, or no role on the first cylinder. */
export function isBackGas(tank: Tank, index: number): boolean {
  if (tank.role === null) return index === 0;
  return tank.role === "back" || tank.role === "left" || tank.role === "right";
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;

function toTank(entry: Record<string, unknown>): Tank {
  // Tokens are kept as stored, known or not: a newer build may have written one this one lacks.
  return {
    role: str(entry.role) as TankRole | null,
    material: str(entry.material) as Tank["material"],
    configuration: str(entry.configuration) as Tank["configuration"],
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
    if (typeof entry !== "object" || entry === null || Array.isArray(entry))
      continue;
    const tank = toTank(entry as Record<string, unknown>);
    if (tank.configuration === "sidemount") {
      out.push(
        { ...tank, role: "left", configuration: "single" },
        { ...tank, role: "right", configuration: "single" },
      );
    } else {
      out.push(tank);
    }
  }
  const first = out[0];
  if (first && first.role === null) out[0] = { ...first, role: "back" };
  return out;
}

/** Whether a cylinder whose size the app assumed contributed to gas used. */
export function usesAssumedSize(tanks: readonly Tank[]): boolean {
  return tanks.some(
    (tank) =>
      tank.sizeBasis === "assumed" &&
      usedBar(tank) !== null &&
      (tank.sizeL ?? 0) > 0,
  );
}
