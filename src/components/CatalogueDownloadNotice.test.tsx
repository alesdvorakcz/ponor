import type { SupabaseClient } from '@supabase/supabase-js';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { createSyncEngine, syncEngine, type SyncOutcome } from '../cloud/syncEngine';
import { createDive } from '../db/dives';
import { createTestDb } from '../db/testDb';
import { setActiveLanguage } from '../i18n';
import { fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { makeStyles } from '../theme/styles';
import { CatalogueDownloadNotice } from './CatalogueDownloadNotice';

jest.mock('../db/client', () => ({ db: {} }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: false, missing: [] } }));
// The engine's own suite proves what a cycle is; here it is asked, and says how it ended.
jest.mock('../cloud/syncEngine', () => ({
  ...jest.requireActual('../cloud/syncEngine'),
  syncEngine: { request: jest.fn() },
}));

const request = syncEngine.request as jest.MockedFunction<typeof syncEngine.request>;

const FAILED = 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.';
const AGAIN = 'Still couldn’t download the dive sites and centres. Try again later. Ponor keeps trying on its own, too.';
const pill = () => screen.getByRole('button', { name: 'Try again' });
const show = () => render(<CatalogueDownloadNotice scheme="light" />);

/** A cycle that is still on its way, and the way to end it. */
function held() {
  let end: (outcome: SyncOutcome) => void = () => undefined;
  request.mockReturnValue(new Promise((resolve) => { end = resolve; }));
  return { end: (outcome: SyncOutcome) => act(async () => end(outcome)) };
}

beforeEach(() => {
  request.mockReset();
});

it('says that the download failed, in the Map’s words, and asks for nothing by itself', async () => {
  await show();
  expect(screen.getByText(FAILED)).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

it('turns the ring in the pill while Ponor tries, and a second press asks nothing more', async () => {
  const cycle = held();
  await show();
  await fireEvent.press(pill());
  await fireEvent.press(pill());
  expect(request).toHaveBeenCalledTimes(1);
  expect(pill().props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(screen.getByTestId('busy-ring')).toBeTruthy();
  // The words do not change under the finger, only once there is an answer.
  expect(screen.getByText(FAILED)).toBeTruthy();
  await cycle.end({ kind: 'downloaded', pulled: 3 });
  expect(screen.queryByTestId('busy-ring')).toBeNull();
  expect(screen.queryByText(AGAIN)).toBeNull();
});

it('takes two presses of one moment as one', async () => {
  held();
  await show();
  const press = () => pill().props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
  await act(async () => {
    press();
    press();
  });
  expect(request).toHaveBeenCalledTimes(1);
});

// A press is answered: the same sentence again would read as a button that does nothing. `skipped` is a
// keychain that would not be read, which is a failed try to whoever pressed.
it.each<SyncOutcome>([{ kind: 'failed' }, { kind: 'skipped' }])('says it in new words when the try fails too ($kind), and can be pressed again', async (outcome) => {
  request.mockResolvedValue(outcome);
  await show();
  await fireEvent.press(pill());
  expect(screen.getByText(AGAIN)).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
  await fireEvent.press(pill());
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByText(AGAIN)).toBeTruthy();
});

// It gave way to a sign-in or an erase (#76): nothing went wrong, and the next cycle is coming.
it('says nothing new about a try that gave way', async () => {
  request.mockResolvedValue({ kind: 'stopped' });
  await show();
  await fireEvent.press(pill());
  expect(screen.getByText(FAILED)).toBeTruthy();
});

// #115's rule for a pull on the Dives list: a press that signs the diver out must say why.
it('says whose logbook the phone keeps when the try ended the session', async () => {
  request.mockResolvedValue({ kind: 'refused', previous: { id: 'u1', email: 'ana@example.com' }, pending: 2 });
  await show();
  await fireEvent.press(pill());
  expect(screen.getByText(/ana@example\.com/)).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
});

it('speaks Czech', async () => {
  setActiveLanguage('cs');
  try {
    request.mockResolvedValue({ kind: 'failed' });
    await show();
    expect(screen.getByText('Lokality a centra se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(screen.getByText('Lokality a centra se pořád nepodařilo stáhnout. Zkuste to později, Ponor to zkouší i sám.')).toBeTruthy();
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

it('keeps off the line above it only where it is told that nothing else does', async () => {
  const gap = (leading: boolean) => {
    const root = render(<CatalogueDownloadNotice scheme="light" leading={leading} />);
    return root.then((r) => StyleSheet.flatten(r.root?.props.style).marginTop);
  };
  expect(await gap(false)).toBeUndefined();
  await cleanup();
  expect(await gap(true)).toBe(makeStyles('light').downloadNoticeLeading.marginTop);
});

/** What one press asks the server for, over the app's own engine, a real database and the fake server. */
describe('what a press asks for', () => {
  const pressed = async (session: 'guest' | 'member') => {
    const db = createTestDb();
    const server = new FakeSyncServer();
    server.seed('dive_sites', { id: 's-1', name: 'Blue Hole', updated_at: '2026-09-01T00:00:00.000Z' });
    await createDive(db, { date: '2026-08-16' });
    const client = fakeSupabaseClient(server, session === 'guest' ? { session: null } : undefined) as unknown as SupabaseClient;
    const engine = createSyncEngine({ db, client: () => client });
    let done: Promise<SyncOutcome> | undefined;
    request.mockImplementation(() => (done = engine.request()));
    await show();
    await fireEvent.press(pill());
    await act(async () => void (await done));
    return { asked: server.calls.map((call) => call.rpc), outcome: await done };
  };

  it('is the catalogue alone for a guest, whose dives stay on the phone', async () => {
    const { asked, outcome } = await pressed('guest');
    expect(asked).toEqual(['pull_catalogue']);
    expect(outcome).toMatchObject({ kind: 'downloaded' });
  });

  it('is the whole sync for a member', async () => {
    const { asked, outcome } = await pressed('member');
    expect(asked).not.toContain('pull_catalogue');
    expect(asked).toContain('pull_changes');
    expect(asked.indexOf('push_changes')).toBeLessThan(asked.indexOf('pull_changes'));
    expect(outcome?.kind).toBe('synced');
  });
});
