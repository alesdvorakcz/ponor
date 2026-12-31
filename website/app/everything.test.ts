import { afterEach, describe, expect, it, vi } from 'vitest';

import { functions, PLACES } from '../test/fakePlaces';
import { CatalogueUnavailable } from './catalogue';
import { everything } from './everything';

const env = { SUPABASE_URL: 'https://catalogue.example', SUPABASE_ANON_KEY: 'x' };
/** A catalogue whose list of sites is this. */
const answering = (places: () => Response) =>
  vi.stubGlobal('fetch', (address: string) => Promise.resolve(address.endsWith('website_places') ? places() : Response.json(functions[address.split('/').at(-1) ?? '']!({}))));
const { sites, centres } = functions.website_places!({}) as { sites: unknown[]; centres: unknown[] };

describe('the whole catalogue (#181)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is how much there is, and every site', async () => {
    answering(() => Response.json({ sites }));
    const { index, sites: all } = await everything(env);
    expect([index.sites, all.length]).toEqual([PLACES.length, PLACES.length]);
  });

  // An import can change a few between the two questions.
  it('may be a few sites off what was counted', async () => {
    answering(() => Response.json({ sites: sites.slice(5) }));
    expect((await everything(env)).sites).toHaveLength(PLACES.length - 5);
  });

  it('has every dive centre for whoever asks, and none at all rather than half of them', async () => {
    answering(() => Response.json({ sites, centres }));
    expect((await everything(env)).centres()).toHaveLength(centres.length);
    answering(() => Response.json({ sites, centres: centres.slice(0, centres.length / 2) }));
    const { centres: half } = await everything(env);
    expect(half).toThrow(CatalogueUnavailable);
  });

  // The front page would lose its world without a word, and a sitemap would say that the rest is gone.
  it.each<[string, () => Response]>([
    ['the list of sites fails alone', () => new Response('{}', { status: 500 })],
    ['the list is empty', () => Response.json({ sites: [] })],
    ['its rows cannot be read', () => Response.json({ sites: sites.map(() => ['not an end']) })],
    ['half of it is missing', () => Response.json({ sites: sites.slice(0, sites.length / 2) })],
  ])('is no catalogue at all when %s', async (_what, places) => {
    answering(places);
    await expect(everything(env)).rejects.toThrow(CatalogueUnavailable);
  });
});
