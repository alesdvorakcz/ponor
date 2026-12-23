import Database from 'better-sqlite3';
import { renderHook, waitFor } from '@testing-library/react-native';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';

import { keepThisVersion, letGoOfAnotherVersion } from '../platform/offlineCopy.web';
import { reloadHelped, reloadOnce } from '../platform/reloadOnce.web';
// The browser's file by its full name: Jest resolves `./client` to the phone's.
import { useMigrations } from './client.web';
import journal from './migrations/meta/_journal.json';
import { OlderThanLogbook } from './olderThanLogbook';

/**
 * **What a browser does before it opens the logbook, and in what order** (#142): a page older than the
 * logbook touches nothing, a newer one lets go of the older one's kept page before it changes a table.
 * The database's record of migrations is a real one; the migrations themselves are Drizzle's, and
 * `migrationUpgrade.test.ts`'s.
 */
let mockLogbook: Database.Database;
const mockDid: string[] = [];

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({ getFirstSync: (sql: string) => mockLogbook.prepare(sql).get() ?? null }),
}));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('../platform/offlineCopy.web', () => ({ keepThisVersion: jest.fn(), letGoOfAnotherVersion: jest.fn() }));
jest.mock('../platform/reloadOnce.web', () => ({ reloadOnce: jest.fn(), reloadHelped: jest.fn() }));

const does = (what: string, returns?: unknown) => () => {
  mockDid.push(what);
  return returns;
};
/** Lets anything left running come to its end. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const times = journal.entries.map((entry) => entry.when).sort((a, b) => a - b);
const newest = times.at(-1)!;

/** A logbook whose tables were last changed at each of `when`, as Drizzle writes it down. */
function logbookChangedAt(when: number[]): void {
  mockLogbook.exec('CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
  for (const time of when) mockLogbook.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('a hash', ?)").run(time);
}

beforeEach(() => {
  mockLogbook = new Database(':memory:');
  mockDid.length = 0;
  jest.mocked(migrate).mockReset().mockImplementation(async () => void mockDid.push('migrate'));
  jest.mocked(letGoOfAnotherVersion).mockReset().mockImplementation(async () => {
    // Takes its time, so that a migration which did not wait for it would be first.
    await new Promise((resolve) => setTimeout(resolve, 5));
    mockDid.push('let go');
  });
  jest.mocked(keepThisVersion).mockReset().mockImplementation(async () => void mockDid.push('keep'));
  jest.mocked(reloadHelped).mockReset().mockImplementation(does('reload helped'));
  jest.mocked(reloadOnce).mockReset().mockImplementation(does('reload', true) as () => boolean);
});
afterEach(() => mockLogbook.close());

it('changes no table before the older version’s page is let go of, and keeps this one once the logbook is open', async () => {
  for (const when of [[], times.slice(0, -1)]) {
    mockLogbook = new Database(':memory:');
    mockDid.length = 0;
    if (when.length > 0) logbookChangedAt(when);
    const { result } = await renderHook(() => useMigrations());
    await waitFor(() => expect(result.current).toEqual({ success: true, error: undefined }));
    expect(mockDid).toEqual(['reload helped', 'let go', 'migrate', 'keep']);
  }
});

it('leaves the older version’s page while there is no table to change', async () => {
  logbookChangedAt(times);
  const { result } = await renderHook(() => useMigrations());
  await waitFor(() => expect(result.current.success).toBe(true));
  expect(mockDid).toEqual(['reload helped', 'migrate', 'keep']);
});

it('touches nothing of a logbook a newer version has had, and asks for the page anew', async () => {
  logbookChangedAt([...times, newest + 1]);
  const { result } = await renderHook(() => useMigrations());
  await waitFor(() => expect(mockDid).toEqual(['reload']));
  await settle();
  expect(result.current).toEqual({ success: false, error: undefined });
  expect(mockDid).toEqual(['reload']);
});

it('says so when asking anew has not helped, and still touches nothing', async () => {
  jest.mocked(reloadOnce).mockImplementation(does('no reload', false) as () => boolean);
  logbookChangedAt([newest + 1, ...times]);
  const { result } = await renderHook(() => useMigrations());
  await waitFor(() => expect(result.current.error).toBeInstanceOf(OlderThanLogbook));
  await settle();
  expect(result.current.success).toBe(false);
  expect(mockDid).toEqual(['no reload']);
});

it('keeps nothing of a version that could not open the logbook', async () => {
  jest.mocked(migrate).mockRejectedValue(new Error('a migration failed'));
  const { result } = await renderHook(() => useMigrations());
  await waitFor(() => expect(result.current.error?.message).toBe('a migration failed'));
  await settle();
  expect(keepThisVersion).not.toHaveBeenCalled();
});
