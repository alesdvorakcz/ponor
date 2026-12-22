import { createDive } from '../db/dives';
import { dismissExportNotice, exportPageInFront, exportPageOpened, exportReport, exportWaits, sayExport } from '../db/exportNotice';
import { logbookChanged } from '../db/importNotice';
import { beginLogbookAct, forgetLogbookAct, logbookAct } from '../db/logbookAct';
import { recordPull, recordPullPosition } from '../db/syncState';
import { createTestDb, type TestDb } from '../db/testDb';
import { shareTextFile } from '../platform/shareFile';
import { runExport, type ExportRequest } from './logbookExport';
import { syncEngine } from './syncEngine';

/**
 * **Where an export's file goes, and where what came of it is said** (#216). A real database, so what is
 * whole and what is a part is read as the app reads it; the network is one promise and the hand-over a spy.
 */
let mockDb: TestDb;
jest.mock('../db/client', () => ({
  get db() {
    return mockDb;
  },
}));
jest.mock('./syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
let mockCovers = true;
jest.mock('../platform/shareFile', () => ({
  shareTextFile: jest.fn(),
  get SHARING_COVERS_THE_SCREEN() {
    return mockCovers;
  },
}));

const mockRequest = syncEngine.request as jest.Mock;
const mockShare = shareTextFile as jest.Mock;
const STAMP = '2026-09-01T00:00:00.000Z';

let undo: (() => void)[] = [];

beforeEach(async () => {
  mockDb = createTestDb();
  mockCovers = true;
  mockShare.mockReset().mockResolvedValue('shared');
  mockRequest.mockReset().mockResolvedValue({ kind: 'failed' });
  await createDive(mockDb, { date: '2026-08-16' });
});

afterEach(() => {
  for (const end of undo) end();
  undo = [];
  dismissExportNotice();
  forgetLogbookAct();
});

/** *Account & data* on screen. */
function pageInFront(): { leave: () => void } {
  const close = exportPageOpened();
  const cover = exportPageInFront();
  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    cover();
    close();
  };
  undo.push(leave);
  return { leave };
}

/** A download that ends when the test says so, whole or not. */
function downloadOnHold() {
  let end: (kind: string) => void = () => {};
  mockRequest.mockImplementation(() => new Promise((resolve) => (end = (kind) => resolve({ kind }))));
  return {
    arrives: async () => {
      await recordPull(mockDb, STAMP);
      end('synced');
    },
    fails: () => end('failed'),
  };
}

const PRESSED: ExportRequest = { file: 'csv', from: 'page', signedIn: true, units: 'metric' };

/** Until no act runs, which is when an export has said what it had to. */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 200 && logbookAct() !== null; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  expect(logbookAct()).toBeNull();
}
/** Until the export is waiting for the download. */
async function waiting(): Promise<void> {
  for (let turn = 0; turn < 200 && !exportWaits(); turn += 1) await new Promise((resolve) => setImmediate(resolve));
  expect(exportWaits()).toBe(true);
}
const shared = () => mockShare.mock.calls.map(([name]) => String(name).replace(/\d{4}-\d{2}-\d{2}/u, 'DAY'));

describe('with the whole logbook here', () => {
  beforeEach(() => recordPull(mockDb, STAMP));

  it('hands the file over while the page is in front, and says nothing', async () => {
    pageInFront();
    runExport(PRESSED);
    await settled();
    expect(shared()).toEqual(['ponor-dives-DAY.csv']);
    expect(exportReport()).toBeNull();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('never says that it waits', async () => {
    pageInFront();
    runExport(PRESSED);
    expect(exportWaits()).toBe(false);
    await settled();
    expect(exportWaits()).toBe(false);
  });

  it('starts nothing while another act runs', () => {
    const end = beginLogbookAct('import');
    runExport(PRESSED);
    expect(logbookAct()).toBe('import');
    end?.();
  });
});

describe('the page left while the logbook downloads', () => {
  beforeEach(() => recordPullPosition(mockDb, 'page-2'));

  it('leaves the file’s word on the Dives list, and opens nothing over what the diver is doing', async () => {
    const page = pageInFront();
    const download = downloadOnHold();
    runExport(PRESSED);
    await waiting();
    page.leave();
    await download.arrives();
    await settled();
    expect(mockShare).not.toHaveBeenCalled();
    expect(exportReport()).toEqual({ report: { kind: 'ready', file: 'csv', part: false }, onList: true });
    expect(exportWaits()).toBe(false);
  });

  it('downloads it in a browser all the same, where it covers nothing', async () => {
    mockCovers = false;
    const page = pageInFront();
    const download = downloadOnHold();
    runExport(PRESSED);
    await waiting();
    page.leave();
    await download.arrives();
    await settled();
    expect(shared()).toEqual(['ponor-dives-DAY.csv']);
    expect(exportReport()).toBeNull();
  });

  it('hands it over as usual on a page opened again before it was ready', async () => {
    const page = pageInFront();
    const download = downloadOnHold();
    runExport(PRESSED);
    await waiting();
    page.leave();
    pageInFront();
    await download.arrives();
    await settled();
    expect(shared()).toEqual(['ponor-dives-DAY.csv']);
    expect(exportReport()).toBeNull();
  });

  it.each([true, false])('says on the list that the rest did not come (a phone: %s)', async (covers) => {
    mockCovers = covers;
    const page = pageInFront();
    const download = downloadOnHold();
    runExport(PRESSED);
    await waiting();
    page.leave();
    download.fails();
    await settled();
    expect(mockShare).not.toHaveBeenCalled();
    expect(exportReport()).toEqual({ report: { kind: 'part', file: 'csv', dives: 1 }, onList: true });
  });

  // Signed out, started over, or another account's now: the word would greet whoever is there next.
  it.each(['arrives', 'fails'] as const)('leaves nothing when the logbook changed while it waited (%s)', async (how) => {
    const page = pageInFront();
    const download = downloadOnHold();
    runExport(PRESSED);
    await waiting();
    page.leave();
    logbookChanged();
    await download[how]();
    await settled();
    expect(exportReport()).toBeNull();
    expect(mockShare).not.toHaveBeenCalled();
  });
});

describe('only part of the logbook here', () => {
  beforeEach(() => recordPullPosition(mockDb, 'page-2'));

  it('is said on the page, and nothing is handed over', async () => {
    pageInFront();
    runExport({ ...PRESSED, file: 'json' });
    await settled();
    expect(exportReport()).toEqual({ report: { kind: 'part', file: 'json', dives: 1 }, onList: false });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it.each([
    ['csv', 'ponor-dives-part-DAY.csv'],
    ['json', 'ponor-logbook-part-DAY.json'],
  ] as const)('is handed over when that is what was asked for, named as a part (%s)', async (file, name) => {
    pageInFront();
    runExport({ ...PRESSED, file });
    await settled();
    mockRequest.mockClear();

    runExport({ ...PRESSED, file, part: true });
    // What the page said stands while the part is made: its button is what turns.
    expect(logbookAct()).toBe('exportPart');
    expect(exportReport()?.report.kind).toBe('part');
    await settled();

    expect(shared()).toEqual([name]);
    expect(exportReport()).toBeNull();
    // The diver has just been told the rest won't come: it isn't asked for again.
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('is handed over whole when the rest has come since', async () => {
    pageInFront();
    runExport(PRESSED);
    await settled();
    await recordPull(mockDb, STAMP);
    runExport({ ...PRESSED, part: true });
    await settled();
    expect(shared()).toEqual(['ponor-dives-DAY.csv']);
  });

  it('is remembered as a part when the page is left before the sheet could open', async () => {
    const page = pageInFront();
    runExport(PRESSED);
    await settled();
    runExport({ ...PRESSED, part: true });
    page.leave();
    await settled();
    expect(mockShare).not.toHaveBeenCalled();
    expect(exportReport()).toEqual({ report: { kind: 'ready', file: 'csv', part: true }, onList: true });

    runExport({ ...PRESSED, from: 'list', part: true });
    await settled();
    expect(shared()).toEqual(['ponor-dives-part-DAY.csv']);
  });
});

describe('Share the file, on the Dives list', () => {
  const READY = { kind: 'ready', file: 'csv', part: false } as const;
  const FROM_LIST: ExportRequest = { ...PRESSED, from: 'list' };

  it('makes the file from the logbook as it is now, hands it over, and the notice goes', async () => {
    await recordPull(mockDb, STAMP);
    sayExport(READY);
    await createDive(mockDb, { date: '2026-08-17' });

    runExport(FROM_LIST);
    // It stands while the file is made: the ring turns in it.
    expect(exportReport()?.report).toEqual(READY);
    await settled();

    expect(shared()).toEqual(['ponor-dives-DAY.csv']);
    expect(String(mockShare.mock.calls[0][1])).toContain('2026-08-17');
    expect(exportReport()).toBeNull();
  });

  it('says there that it failed', async () => {
    await recordPull(mockDb, STAMP);
    sayExport(READY);
    mockShare.mockRejectedValue(new Error('disk full'));
    runExport(FROM_LIST);
    await settled();
    expect(exportReport()).toEqual({ report: { kind: 'failed' }, onList: true });
  });

  // Review of PR #217: a server that refuses this device's push never lets a download begin, so waiting for
  // one ended in the same notice at every press, and the dives had no way out of the phone.
  it('hands over what was made on this device when no download has ever begun', async () => {
    sayExport(READY);
    runExport(FROM_LIST);
    await settled();
    expect(shared()).toEqual(['ponor-dives-DAY.csv']);
    expect(exportReport()).toBeNull();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // The server can send a download back to the start (#76), and the press then waits like any other.
  it('goes back to waiting for a press when the logbook had to be downloaded again', async () => {
    await recordPullPosition(mockDb, 'page-2');
    sayExport(READY);
    const download = downloadOnHold();
    runExport(FROM_LIST);
    await waiting();
    await download.arrives();
    await settled();
    expect(mockShare).not.toHaveBeenCalled();
    expect(exportReport()).toEqual({ report: READY, onList: true });
  });
});

it('puts away what the last export said when another starts', async () => {
  await recordPull(mockDb, STAMP);
  sayExport({ kind: 'failed' });
  pageInFront();
  runExport(PRESSED);
  expect(exportReport()).toBeNull();
  await settled();
});

/** The page is still in front, and its ring has stopped: the diver looking at it is told, without a file. */
it('says on the page that it failed when the logbook changed under it, and hands nothing over', async () => {
  const download = downloadOnHold();
  await recordPullPosition(mockDb, 'page-2');
  pageInFront();
  runExport(PRESSED);
  await waiting();
  logbookChanged();
  await download.arrives();
  await settled();
  expect(mockShare).not.toHaveBeenCalled();
  expect(exportReport()).toEqual({ report: { kind: 'failed' }, onList: false });
});

it('says where a phone cannot share a file', async () => {
  await recordPull(mockDb, STAMP);
  mockShare.mockResolvedValue('unavailable');
  pageInFront();
  runExport(PRESSED);
  await settled();
  expect(exportReport()).toEqual({ report: { kind: 'unavailable' }, onList: false });
});
