import { act, renderHook } from '@testing-library/react-native';

import { useCatalogueDownloaded } from '../db/useCatalogueDownloaded';
import { noteDownload, useCatalogueDownload } from './catalogueDownload';
import { cloud } from './supabase';

jest.mock('../db/useCatalogueDownloaded', () => ({ useCatalogueDownloaded: jest.fn() }));
jest.mock('./supabase', () => ({ cloud: { configured: true } }));

const mockDownloaded = useCatalogueDownloaded as jest.Mock;
const build = cloud as { configured: boolean };

beforeEach(() => {
  build.configured = true;
  mockDownloaded.mockReturnValue(false);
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
