import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { functions } from '../test/fakePlaces';
import { readIndex, readPlaces } from './catalogueLists';
import { placesFileOf } from './placesFileMade';

const FILE = placesFileOf(readIndex(functions.website_index!({})), readPlaces(functions.website_places!({})));

describe('the file of all sites in a browser (#181)', () => {
  const ask = vi.fn<typeof fetch>();
  const loaded = async () => (await import('./placesInBrowser')).loadPlaces;
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('fetch', ask.mockReset().mockImplementation(async () => Response.json(FILE)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is asked for once in a visit, and again after it did not come', async () => {
    const loadPlaces = await loaded();
    ask.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(loadPlaces()).rejects.toThrow('Failed to fetch');
    await Promise.all([loadPlaces(), loadPlaces()]);
    await loadPlaces();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('is asked for anew when it hangs, for everybody who asks after that', async () => {
    const loadPlaces = await loaded();
    ask.mockImplementationOnce((_file, how) => new Promise((_done, stop) => how!.signal!.addEventListener('abort', () => stop(how!.signal!.reason as Error))));
    const hung = loadPlaces();
    const next = loadPlaces(true);
    await expect(hung).rejects.toThrow();
    expect(await next).toEqual(FILE);
    await loadPlaces();
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
