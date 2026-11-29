import {
  ALU_RENTAL_COUNTRIES,
  assumedCylinder,
  cylinderName,
  namedCylinder,
  normalizeTanks,
  usesAssumedSize,
} from "./cylinders";
import { gasUsedLitres } from "./derived";
import type { Tank } from "./types";

describe("namedCylinder", () => {
  it("holds the spec table the spec fixes", () => {
    expect(namedCylinder("12")).toEqual({
      sizeL: 12,
      material: "steel",
      workingBar: null,
    });
    expect(namedCylinder("AL80")).toEqual({
      sizeL: 11.1,
      material: "alu",
      workingBar: 207,
    });
    expect(namedCylinder("AL40")).toEqual({
      sizeL: 5.7,
      material: "alu",
      workingBar: 207,
    });
    expect(namedCylinder("7")).toEqual({
      sizeL: 7,
      material: "steel",
      workingBar: null,
    });
  });
});

describe("cylinderName", () => {
  it.each([
    [{ sizeL: 11.1, material: "alu" }, "AL80"],
    [{ sizeL: 11.14, material: "alu" }, "AL80"],
    [{ sizeL: 11.1, material: "steel" }, null],
    [{ sizeL: 12, material: "steel" }, "12"],
    [{ sizeL: 12, material: null }, "12"],
    [{ sizeL: 12, material: "alu" }, null],
    [{ sizeL: 5.7, material: "alu" }, "AL40"],
    [{ sizeL: 11, material: "steel" }, null],
    [{ sizeL: null, material: "steel" }, null],
  ])("reads %o as %s", (tank, name) =>
    expect(cylinderName(tank as never)).toBe(name),
  );
});

describe("assumedCylinder", () => {
  it.each([
    ["EG", "AL80"],
    ["eg", "AL80"],
    ["MV", "AL80"],
    ["US", "AL80"],
    ["HR", "12"],
    [null, "12"],
    ["", "12"],
  ])("%s assumes %s", (country, key) =>
    expect(assumedCylinder(country)).toBe(key),
  );

  it("holds the issue #44 list", () => {
    for (const c of [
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
    ])
      expect(ALU_RENTAL_COUNTRIES.has(c)).toBe(true);
    expect(ALU_RENTAL_COUNTRIES.size).toBe(35);
  });
});

describe("normalizeTanks", () => {
  it("splits a legacy sidemount entry into left and right, pressures on both, so gas used is unchanged", () => {
    const legacy = [
      {
        material: "alu",
        configuration: "sidemount",
        sizeL: 11.1,
        workingBar: 207,
        o2Pct: 32,
        hePct: null,
        startBar: 200,
        endBar: 90,
      },
    ];
    const tanks = normalizeTanks(legacy);
    expect(
      tanks.map((t) => [t.role, t.configuration, t.startBar, t.endBar]),
    ).toEqual([
      ["left", "single", 200, 90],
      ["right", "single", 200, 90],
    ]);
    expect(gasUsedLitres(tanks)).toBeCloseTo(2 * 11.1 * 110);
  });

  it("fills missing keys with null and gives the first entry the back role", () => {
    const [first, second] = normalizeTanks([{ sizeL: 12 }, { o2Pct: 50 }]);
    expect(first).toEqual({
      role: "back",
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

  it("keeps a token this build does not know", () => {
    const [t] = normalizeTanks([
      { role: "sling", sizeBasis: "measured", sizeL: 12 },
    ]);
    expect(t?.role).toBe("sling");
    expect(t?.sizeBasis).toBe("measured");
  });

  it("reads a non-array as no cylinders, and drops entries that are not objects", () => {
    expect(normalizeTanks(null)).toEqual([]);
    expect(normalizeTanks("x")).toEqual([]);
    expect(normalizeTanks([3, null, { sizeL: 12 }])).toHaveLength(1);
  });
});

describe("usesAssumedSize", () => {
  it("is true only when an assumed cylinder contributed to gas used", () => {
    const t = (over: Partial<Tank>): Tank => ({
      ...normalizeTanks([{}])[0]!,
      ...over,
    });
    expect(
      usesAssumedSize([
        t({ sizeBasis: "assumed", sizeL: 12, startBar: 210, endBar: 60 }),
      ]),
    ).toBe(true);
    expect(usesAssumedSize([t({ sizeBasis: "assumed", sizeL: 12 })])).toBe(
      false,
    );
    expect(usesAssumedSize([t({ sizeL: 12, startBar: 210, endBar: 60 })])).toBe(
      false,
    );
  });
});
