// src/db/attachProfile.test.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { mergedPatch, proposePairing } from '../domain/import/profileMerge';
import { importerFor, readImportFile } from '../domain/import/registry';
import { attachProfile, checkIdentity } from './attachProfile';
import * as diveSamplesModule from './diveSamples';
import { getDiveSamples } from './diveSamples';
import { createDive, getDive, listDives, softDeleteDive } from './dives';
import { importFiles } from './importDives';
import { type DiveSample } from './schema';
import { createTestDb, type TestDb } from './testDb';

const bytes = new Uint8Array(
  readFileSync(join(__dirname, '..', 'domain', 'import', '__fixtures__', 'suunto-d5.json')),
);
const importer = importerFor(bytes)!;
const source = importer.source;
const importId = importer.parse(bytes)[0]!.importId;

const series: readonly DiveSample[] = [
  [0, 0, null, null],
  [60, 12.5, 18, null],
  [120, 0, 17, null],
];

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const hand = (extra: Partial<Parameters<typeof createDive>[1]> = {}) =>
  createDive(db, { date: '2026-02-01', maxDepthM: 10, ...extra });

it('writes the patch and the series onto the same dive', async () => {
  const dive = await hand();
  const out = await attachProfile(db, dive.id, {
    source,
    importId,
    patch: { maxDepthM: 24.33, importSource: source, importId },
    series,
  });
  expect(out).toEqual({ written: true });
  expect(await getDive(db, dive.id)).toMatchObject({
    id: dive.id,
    maxDepthM: 24.33,
    importSource: source,
    importId,
  });
  expect(await getDiveSamples(db, dive.id)).toEqual(series);
});

it('refuses when another live dive holds the identity, and writes nothing', async () => {
  const holder = await hand({ importSource: source, importId });
  const dive = await hand();
  const out = await attachProfile(db, dive.id, { source, importId, patch: { maxDepthM: 99 }, series });
  expect(out).toEqual({ written: false, refusal: { kind: 'heldBy', diveId: holder.id } });
  expect((await getDive(db, dive.id))?.maxDepthM).toBe(10);
  expect(await getDiveSamples(db, dive.id)).toBeNull();
  expect(await getDiveSamples(db, holder.id)).toBeNull();
});

it('lets a soft-deleted holder go', async () => {
  const holder = await hand({ importSource: source, importId });
  await softDeleteDive(db, holder.id);
  const dive = await hand();
  const out = await attachProfile(db, dive.id, {
    source,
    importId,
    patch: { importSource: source, importId },
    series,
  });
  expect(out).toEqual({ written: true });
  expect(await getDiveSamples(db, dive.id)).toEqual(series);
});

it('on the dive’s own identity writes the samples only, ignoring the patch', async () => {
  const dive = await hand({ importSource: source, importId });
  const out = await attachProfile(db, dive.id, { source, importId, patch: { maxDepthM: 99 }, series });
  expect(out).toEqual({ written: true });
  expect((await getDive(db, dive.id))?.maxDepthM).toBe(10);
  expect(await getDiveSamples(db, dive.id)).toEqual(series);
});

it('on the dive’s own identity with no series writes nothing', async () => {
  const dive = await hand({ importSource: source, importId });
  const before = await getDive(db, dive.id);
  const out = await attachProfile(db, dive.id, { source, importId, patch: null, series: null });
  expect(out).toEqual({ written: true });
  expect(await getDive(db, dive.id)).toEqual(before);
  expect(await getDiveSamples(db, dive.id)).toBeNull();
});

it('refuses a dive that carries another identity', async () => {
  const dive = await hand({ importSource: source, importId: 'something-else' });
  expect(await checkIdentity(db, dive.id, source, importId)).toEqual({
    ok: false,
    refusal: { kind: 'otherFile' },
  });
  expect(await attachProfile(db, dive.id, { source, importId, patch: { maxDepthM: 1 }, series })).toEqual({
    written: false,
    refusal: { kind: 'otherFile' },
  });
  expect(await getDiveSamples(db, dive.id)).toBeNull();
});

it('refuses a dive that is gone, and one that never existed', async () => {
  const dive = await hand();
  await softDeleteDive(db, dive.id);
  const gone = { ok: false, refusal: { kind: 'gone' } };
  expect(await checkIdentity(db, dive.id, source, importId)).toEqual(gone);
  expect(await checkIdentity(db, 'no-such-dive', source, importId)).toEqual(gone);
});

it('says same:false for a dive with no identity and no holder', async () => {
  const dive = await hand();
  expect(await checkIdentity(db, dive.id, source, importId)).toEqual({ ok: true, same: false });
});

it('throws on a caller bug: no patch for a dive that does not hold the identity', async () => {
  const dive = await hand();
  await expect(attachProfile(db, dive.id, { source, importId, patch: null, series })).rejects.toThrow(
    /patch/,
  );
});

// The page hands the writer `mergedPatch`'s answer, which is built as a record and cast to a
// patch: a key that names no column would make `updateDive` refuse every save while every test
// with a hand-built patch stayed green. So once, the whole way: the committed file, read as the
// dive detail reads it, merged onto a dive logged by hand as the page proposes, and written.
it('writes a real merged patch: the file’s values, its gas on the diver’s cylinder, and its identity', async () => {
  const read = readImportFile(bytes);
  if (read.kind !== 'read') throw new Error(`the fixture read as ${read.kind}`);
  const { imported } = read;
  const logged = await hand({
    date: imported.dive.date,
    maxDepthM: 25,
    tanks: [
      {
        role: 'back', material: 'steel', configuration: 'single', sizeL: 15, workingBar: 232,
        o2Pct: 21, hePct: null, startBar: 200, endBar: 50, sizeBasis: null,
      },
    ],
  });
  const patch = mergedPatch(logged, imported, read.source, {
    pairing: proposePairing(logged.tanks, imported.dive.tanks ?? []),
    refused: new Set(),
  });

  const out = await attachProfile(db, logged.id, {
    source: read.source,
    importId: imported.importId,
    patch,
    series: imported.series,
  });

  expect(out).toEqual({ written: true });
  const after = await getDive(db, logged.id);
  const [gas] = imported.dive.tanks ?? [];
  expect(after).toMatchObject({
    id: logged.id,
    date: imported.dive.date,
    timeIn: imported.dive.timeIn,
    maxDepthM: imported.dive.maxDepthM,
    durationMin: imported.dive.durationMin,
    avgDepthM: imported.dive.avgDepthM,
    waterTempC: imported.dive.waterTempC,
    importSource: read.source,
    importId: imported.importId,
    importDevice: imported.dive.importDevice,
  });
  expect(after?.tanks).toEqual([
    {
      role: 'back', material: 'steel', configuration: 'single', sizeL: gas?.sizeL, workingBar: gas?.workingBar,
      o2Pct: 21, hePct: null, startBar: gas?.startBar, endBar: gas?.endBar, sizeBasis: null,
    },
  ]);
  expect(await getDiveSamples(db, logged.id)).toEqual(imported.series);
});

it('writes the dive first: a failed samples write leaves the identity, and Settings import completes it', async () => {
  const dive = await hand();
  jest.spyOn(diveSamplesModule, 'putDiveSamples').mockRejectedValueOnce(new Error('disk full'));
  await expect(
    attachProfile(db, dive.id, { source, importId, patch: { importSource: source, importId }, series }),
  ).rejects.toThrow('disk full');
  expect(await getDive(db, dive.id)).toMatchObject({ importSource: source, importId });
  expect(await getDiveSamples(db, dive.id)).toBeNull();

  const out = await importFiles(db, [{ name: 'a.json', bytes }]);

  expect(out).toMatchObject({ imported: 1, alreadyThere: 0, failed: [] });
  expect(await listDives(db)).toHaveLength(1);
  expect(await getDiveSamples(db, dive.id)).not.toBeNull();
});
