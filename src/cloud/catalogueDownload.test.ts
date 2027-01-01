import { act, renderHook } from '@testing-library/react-native';

import { useCatalogueDownloaded } from '../db/useCatalogueDownloaded';
import { useLogbookDownloaded } from '../db/useLogbookDownloaded';
import { noteDownload, noteSynced, useCatalogueDownload, useFirstLogbookDownload, useLogbookDownload } from './catalogueDownload';
import { cloud } from './supabase';
import { useAuthSession } from './useAuthSession';
import { useLogbookOwner } from './useLogbookOwner';

jest.mock('../db/useCatalogueDownloaded', () => ({ useCatalogueDownloaded: jest.fn() }));
jest.mock('../db/useLogbookDownloaded', () => ({ useLogbookDownloaded: jest.fn() }));
jest.mock('./supabase', () => ({ cloud: { configured: true } }));
jest.mock('./useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('./useLogbookOwner', () => ({ useLogbookOwner: jest.fn() }));

const mockDownloaded = useCatalogueDownloaded as jest.Mock;
const mockLogbook = useLogbookDownloaded as jest.Mock;
const mockSession = useAuthSession as jest.Mock;
const mockOwner = useLogbookOwner as jest.Mock;
const build = cloud as { configured: boolean };

beforeEach(() => {
  build.configured = true;
  mockDownloaded.mockReturnValue(false);
  mockLogbook.mockReturnValue(false);
  mockSession.mockReturnValue({ session: { user: { id: 'u1' } }, resolved: true });
  mockOwner.mockReturnValue(null);
  noteDownload(false);
  noteSynced(false);
});

it('is running until the first download is over', async () => {
  const { result } = await renderHook(() => useCatalogueDownload());
  expect(result.current).toBe('running');
});

it('has failed after a failed cycle, until a page lands or a cycle finishes', async () => {
  const { result } = await renderHook(() => useCatalogueDownload());
  await act(async () => noteDownload(true));
  expect(result.current).toBe('failed');
  await act(async () => noteDownload(false));
  expect(result.current).toBe('running');
});

it('is done for good once one has finished, whatever a later cycle does', async () => {
  mockDownloaded.mockReturnValue(true);
  const { result } = await renderHook(() => useCatalogueDownload());
  await act(async () => noteDownload(true));
  expect(result.current).toBe('done');
});

it('says that it does not know before the device has been read', async () => {
  mockDownloaded.mockReturnValue(undefined);
  expect((await renderHook(() => useCatalogueDownload())).result.current).toBe('unread');
});

it('has nothing to download on a build with no backend', async () => {
  mockDownloaded.mockReturnValue(false);
  build.configured = false;
  expect((await renderHook(() => useCatalogueDownload())).result.current).toBe('done');
});

/** #181: a row of the website opens a dive in a browser that has signed in a moment ago and has no logbook yet. */
describe('an account’s logbook', () => {
  const said = async () => (await renderHook(() => useLogbookDownload())).result;

  it('is on its way until the account’s first download is over, though a guest’s brought the catalogue', async () => {
    mockDownloaded.mockReturnValue(true);
    expect((await said()).current).toBe('running');
  });

  it('has failed after a failed cycle', async () => {
    const result = await said();
    await act(async () => noteDownload(true));
    expect(result.current).toBe('failed');
  });

  it('is here once it is over', async () => {
    mockLogbook.mockReturnValue(true);
    noteSynced();
    expect((await said()).current).toBe('done');
  });

  /** The website asks the server itself, so it can know of a dive that was logged on the phone since this browser last asked. */
  it('may lack a dive until the server was asked since the app opened, however whole it once was', async () => {
    mockLogbook.mockReturnValue(true);
    const result = await said();
    expect(result.current).toBe('running');
    await act(async () => noteDownload(true));
    expect(result.current).toBe('failed');
    await act(async () => {
      noteDownload(false);
      noteSynced();
    });
    expect(result.current).toBe('done');
    // Asked once is enough: what comes later is news like any other.
    await act(async () => noteDownload(true));
    expect(result.current).toBe('done');
  });

  /** Nothing is asked for then, so nothing will come by itself. */
  it.each([['part of it here', false], ['the whole of it here', true]])('waits for its diver to sign in when nobody is, %s', async (_what, downloaded) => {
    mockSession.mockReturnValue({ session: null, resolved: true });
    mockOwner.mockReturnValue({ id: 'u1', email: null });
    mockLogbook.mockReturnValue(downloaded);
    expect((await said()).current).toBe('signedOut');
  });

  /** The library answers *nobody* then too, and keeps the session: telling its diver to sign in would be wrong. */
  it('has failed when the session could not be renewed because nothing was reached', async () => {
    mockSession.mockReturnValue({ session: null, resolved: true });
    mockOwner.mockReturnValue({ id: 'u1', email: null });
    const result = await said();
    await act(async () => noteDownload(true));
    expect(result.current).toBe('failed');
    await act(async () => noteDownload(false));
    expect(result.current).toBe('signedOut');
  });

  it('is here for a guest, whose is nowhere else', async () => {
    mockSession.mockReturnValue({ session: null, resolved: true });
    expect((await said()).current).toBe('done');
  });

  it.each([
    ['the device has been read', undefined, { session: { user: { id: 'u1' } }, resolved: true }],
    ['it is known who is signed in', false, { session: null, resolved: false }],
  ])('is not spoken of before %s', async (_what, downloaded, session) => {
    mockLogbook.mockReturnValue(downloaded);
    mockSession.mockReturnValue(session);
    expect((await said()).current).toBe('unread');
  });

  it('is here on a build with no backend', async () => {
    build.configured = false;
    expect((await said()).current).toBe('done');
  });
});

describe('whether the logbook has ever been here whole (#165)', () => {
  const said = async () => (await renderHook(() => useFirstLogbookDownload())).result;
  const nobody = { session: null, resolved: true };

  it('is running for an account until its first download ends, and failed after a failed cycle', async () => {
    const result = await said();
    expect(result.current).toBe('running');
    await act(async () => noteDownload(true));
    expect(result.current).toBe('failed');
  });

  // Where `useLogbookDownload` waits for a cycle since the app opened: a diver on a boat searches the
  // logbook they have.
  it('is done for good once one has ended, without a cycle since the app opened', async () => {
    mockLogbook.mockReturnValue(true);
    const result = await said();
    await act(async () => noteDownload(true));
    expect(result.current).toBe('done');
  });

  it('is done for a guest, and not for an account signed out half way', async () => {
    mockSession.mockReturnValue(nobody);
    expect((await said()).current).toBe('done');
    mockOwner.mockReturnValue({ userId: 'u1', email: 'diver@example.com' });
    expect((await said()).current).toBe('failed');
  });

  it('does not know before the device and the session have answered, and has nothing to wait for without a backend', async () => {
    mockLogbook.mockReturnValue(undefined);
    expect((await said()).current).toBe('unread');
    mockLogbook.mockReturnValue(false);
    mockSession.mockReturnValue({ session: null, resolved: false });
    expect((await said()).current).toBe('unread');
    build.configured = false;
    expect((await said()).current).toBe('done');
  });
});
