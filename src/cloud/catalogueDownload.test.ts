import { act, renderHook } from '@testing-library/react-native';

import { useCatalogueDownloaded } from '../db/useCatalogueDownloaded';
import { useLogbookDownloaded } from '../db/useLogbookDownloaded';
import { noteDownload, useCatalogueDownload, useLogbookDownload } from './catalogueDownload';
import { cloud } from './supabase';
import { useAuthSession } from './useAuthSession';

jest.mock('../db/useCatalogueDownloaded', () => ({ useCatalogueDownloaded: jest.fn() }));
jest.mock('../db/useLogbookDownloaded', () => ({ useLogbookDownloaded: jest.fn() }));
jest.mock('./supabase', () => ({ cloud: { configured: true } }));
jest.mock('./useAuthSession', () => ({ useAuthSession: jest.fn() }));

const mockDownloaded = useCatalogueDownloaded as jest.Mock;
const mockLogbook = useLogbookDownloaded as jest.Mock;
const mockSession = useAuthSession as jest.Mock;
const build = cloud as { configured: boolean };

beforeEach(() => {
  build.configured = true;
  mockDownloaded.mockReturnValue(false);
  mockLogbook.mockReturnValue(false);
  mockSession.mockReturnValue({ session: { user: { id: 'u1' } }, resolved: true });
  noteDownload(false);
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
    expect((await said()).current).toBe('done');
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
