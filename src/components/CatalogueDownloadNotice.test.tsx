import type { SupabaseClient } from '@supabase/supabase-js';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { forgetAsking } from '../cloud/askedDownload';
import { createSyncEngine, syncEngine, type SyncOutcome } from '../cloud/syncEngine';
import { createDive } from '../db/dives';
import { createTestDb } from '../db/testDb';
import { setActiveLanguage } from '../i18n';
import { fakeSupabaseClient, FakeSyncServer } from '../testing/fakeSyncServer';
import { makeStyles } from '../theme/styles';
import { CatalogueDownloadNotice, RING_AT_LEAST_MS } from './CatalogueDownloadNotice';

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
const ring = () => screen.queryByTestId('busy-ring');
const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
/** A press, and the time its ring stands at the least. */
async function pressed(button = pill()) {
  await fireEvent.press(button);
  await pass(RING_AT_LEAST_MS);
}

/** A cycle that is still on its way, and the way to end it. */
function held() {
  let end: (outcome: SyncOutcome) => void = () => undefined;
  request.mockReturnValue(new Promise((resolve) => { end = resolve; }));
  return { end: (outcome: SyncOutcome) => act(async () => end(outcome)) };
}

beforeEach(() => {
  jest.useFakeTimers();
  request.mockReset();
  forgetAsking();
});
afterEach(async () => {
  await cleanup();
  jest.useRealTimers();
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
  expect(ring()).not.toBeNull();
  // The words do not change under the finger, only once there is an answer.
  expect(screen.getByText(FAILED)).toBeTruthy();
  // A try that takes longer than the ring's least time is not cut short by it.
  await pass(RING_AT_LEAST_MS * 5);
  expect(ring()).not.toBeNull();
  await cycle.end({ kind: 'downloaded', pulled: 3 });
  expect(ring()).toBeNull();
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
  await pressed();
  expect(screen.getByText(AGAIN)).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
  await pressed();
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByText(AGAIN)).toBeTruthy();
});

// Review of PR #258: with no signal a try fails at once. From the second press on the words are the same
// before and after it, so the ring is the whole of the answer, and it was gone before it could be seen.
it('keeps the ring long enough to be seen when a try fails at once', async () => {
  request.mockResolvedValue({ kind: 'failed' });
  await show();
  await pressed();
  await fireEvent.press(pill());
  await pass(RING_AT_LEAST_MS - 1);
  expect(ring()).not.toBeNull();
  await pass(1);
  expect(ring()).toBeNull();
});

// The second review of PR #258: Search draws a new list, and so a new card, for every letter typed.
it('goes on from where the last card was when it is drawn anew', async () => {
  const cycle = held();
  await show();
  await pressed();
  await cleanup();
  await show();
  expect(ring()).not.toBeNull();
  await fireEvent.press(pill());
  expect(request).toHaveBeenCalledTimes(1);
  await cycle.end({ kind: 'failed' });
  expect(ring()).toBeNull();
  expect(screen.getByText(AGAIN)).toBeTruthy();
  await cleanup();
  await show();
  expect(screen.getByText(AGAIN)).toBeTruthy();
});

it('does not turn for ever should a try ever throw', async () => {
  request.mockRejectedValue(new Error('the engine promised not to'));
  await show();
  await pressed();
  expect(ring()).toBeNull();
  expect(screen.getByText(AGAIN)).toBeTruthy();
});

// A screen reader is told when the words change, where the platform has such a thing (Android, a browser).
it('says its words again to a screen reader when they change', async () => {
  await show();
  expect(screen.getByText(FAILED).props.accessibilityLiveRegion).toBe('polite');
});

// It gave way to a sign-in or an erase (#76): nothing went wrong, and the next cycle is coming.
it('says nothing new about a try that gave way', async () => {
  request.mockResolvedValue({ kind: 'stopped' });
  await show();
  await pressed();
  expect(screen.getByText(FAILED)).toBeTruthy();
});

// #115's rule for a pull on the Dives list: a press that signs the diver out must say why.
it('says whose logbook the phone keeps when the try ended the session', async () => {
  request.mockResolvedValue({ kind: 'refused', previous: { id: 'u1', email: 'ana@example.com' }, pending: 2 });
  await show();
  await pressed();
  expect(screen.getByText(/ana@example\.com/)).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
});

it('speaks Czech', async () => {
  setActiveLanguage('cs');
  try {
    request.mockResolvedValue({ kind: 'failed' });
    await show();
    expect(screen.getByText('Lokality a centra se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.')).toBeTruthy();
    await pressed(screen.getByRole('button', { name: 'Zkusit znovu' }));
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
  const asksFor = async (session: 'guest' | 'member') => {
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
    const { asked, outcome } = await asksFor('guest');
    expect(asked).toEqual(['pull_catalogue']);
    expect(outcome).toMatchObject({ kind: 'downloaded' });
  });

  it('is the whole sync for a member', async () => {
    const { asked, outcome } = await asksFor('member');
    expect(asked).not.toContain('pull_catalogue');
    expect(asked).toContain('pull_changes');
    expect(asked.indexOf('push_changes')).toBeLessThan(asked.indexOf('pull_changes'));
    expect(outcome?.kind).toBe('synced');
  });
});
