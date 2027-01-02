import { RouterContextProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { functions } from '../test/fakePlaces';
import { catalogueEnv } from './context';
import { loader } from './routes/home';
import { endsNamed } from './worthALookView';

const env = { SUPABASE_URL: 'https://catalogue.example', SUPABASE_ANON_KEY: 'x' };
const asked = vi.fn();
/** The front page's loader over a catalogue whose `website_look` answers this. */
async function front(look: (signal: AbortSignal) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', (address: string, { body, signal }: { body: string; signal: AbortSignal }) => {
    const fn = address.split('/').at(-1) ?? '';
    if (fn !== 'website_look') return Promise.resolve(Response.json(functions[fn]!(JSON.parse(body) as Record<string, unknown>)));
    asked(JSON.parse(body));
    return Promise.resolve(look(signal));
  });
  const context = new RouterContextProvider();
  context.set(catalogueEnv, env);
  const answer = (await loader({ context } as unknown as Parameters<typeof loader>[0])) as { data: { kind: string; view?: { look: { places: { name: string; photo: object | null }[] }[] | null } } };
  return { kind: answer.data.kind, places: answer.data.view?.look?.map(({ places }) => places[0]) };
}

describe('the front page and what the server says of the places it names (#274)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    asked.mockClear();
  });

  it('asks once, about all of them', async () => {
    const { places } = await front(() => Response.json(functions.website_look!({ p_ends: endsNamed() })));
    expect(asked).toHaveBeenCalledExactlyOnceWith({ p_ends: endsNamed() });
    expect(places?.map((place) => place?.photo !== null)).toEqual([true, false, false]);
  });

  // The website goes out at the merge, and the function when the owner pastes it.
  it.each<[string, () => Response]>([
    ['has no such function yet', () => new Response('{"code":"PGRST202"}', { status: 404 })],
    ['answers something else', () => Response.json(null)],
    ['answers no JSON', () => new Response('<html>')],
  ])('is whole, in words alone, when the server %s', async (_what, look) => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { kind, places } = await front(look);
    expect(kind).toBe('home');
    expect(places?.map((place) => [place?.name, place?.photo])).toEqual([['Åland Wreck', null], ['Lucky Reef', null], ['Blue Cave', null]]);
    expect(String(said.mock.calls[0])).toMatch(/^CatalogueUnavailable: website_look/);
  });

  it('is there after two seconds when the server says nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers();
    const page = front((signal) => new Promise((_answer, refuse) => signal.addEventListener('abort', () => refuse(new Error('aborted')))));
    await vi.advanceTimersByTimeAsync(2_000);
    vi.useRealTimers();
    expect((await page).places?.map((place) => place?.photo)).toEqual([null, null, null]);
  });

  it('passes over a damaged line, and keeps the others', async () => {
    const { places } = await front(() => Response.json({ '42d4ef96207f': ['42d4ef96207f', 'x'], '08ea91775f32': 7, nonsense: ['994351fc0138', []], '994351fc0138': [null, []] }));
    expect(places?.map((place) => place?.photo)).toEqual([null, null, null]);
  });
});
