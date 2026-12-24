import fs from 'node:fs';
import path from 'node:path';

import { APP_CACHE, KEPT_PAGE, keepThisVersion, letGoOfAnotherVersion } from './offlineCopy.web';

/**
 * **What a browser keeps to open the app without a network** (#142).
 *
 * The browser is faked, because Jest has none: a cache that is a map by address, a server that is a
 * map by path, and the scripts of the page that is running. `public/sw.js`, which serves what is
 * kept, has its own suite under `scripts/web`.
 */
const ORIGIN = 'https://ponor.app';
const href = (key: string) => new URL(key, ORIGIN).href;
/** The kept page's address: the worker's file and the app stand in one folder, so both reach it by its name. */
const PAGE = `${ORIGIN}/app/${KEPT_PAGE}`;

const cache = new Map<string, string>();
/** What was put in the cache and dropped from it, in order. */
const steps: string[] = [];
const server = new Map<string, string>();
const asked: { path: string; init: RequestInit }[] = [];
const register = jest.fn<Promise<void>, [string, RegistrationOptions]>();
let running: string[] = [];
const STYLE = '/app/_expo/static/css/a-0.css';

const page = (...bundles: string[]) =>
  `<html><head><link rel="stylesheet" href="${STYLE}"></head><body>${bundles
    .map((bundle) => `<script src="${bundle}" defer></script>`)
    .join('')}</body></html>`;
/** A response, whose body can be read once, as a real one's. */
function answer(text: string) {
  let read = false;
  const body = async () => {
    if (read) throw new TypeError('body stream already read');
    read = true;
    return text;
  };
  return {
    text: body,
    json: async () => JSON.parse(await body()) as unknown,
    clone: () => {
      if (read) throw new TypeError('body is already used');
      return answer(text);
    },
  };
}

/** The files of one version on the server, its page and its list; the running tab is `version`'s when told. */
function deploy(version: string, { runs = false } = {}) {
  const entry = `/app/_expo/static/js/web/entry-${version}.js`;
  const common = '/app/_expo/static/js/web/__common-1.js';
  server.set('/app/', page(common, entry));
  server.set(common, 'shared');
  server.set(STYLE, 'the styles');
  server.set(entry, version);
  server.set(`/app/_expo/static/js/web/[id]-${version}.js`, `a page of ${version}`);
  const files = [STYLE, common, entry, `/app/_expo/static/js/web/[id]-${version}.js`];
  server.set('/app/app-files.json', JSON.stringify({ files: Object.fromEntries(files.map((file) => [file, `hash of ${file}`])) }));
  if (runs) running = [STYLE, common, entry];
  return files.map(href);
}

const globals = globalThis as unknown as Record<string, unknown>;
const before = Object.fromEntries(['caches', 'document', 'location', 'navigator', 'fetch', '__DEV__'].map((name) => [name, globals[name]]));

beforeEach(() => {
  process.env.EXPO_BASE_URL = '/app';
  cache.clear();
  server.clear();
  steps.length = 0;
  asked.length = 0;
  running = [];
  register.mockReset().mockResolvedValue(undefined);
  Object.assign(globals, {
    __DEV__: false,
    location: { origin: ORIGIN },
    navigator: { serviceWorker: { register } },
    document: {
      querySelectorAll: (which: string) => {
        expect(which).toBe('script[src], link[href]');
        return running.map((file) => {
          const attribute = file.endsWith('.css') ? 'href' : 'src';
          return { getAttribute: (name: string) => (name === attribute ? file : null) };
        });
      },
    },
    caches: {
      open: async (name: string) => {
        expect(name).toBe(APP_CACHE);
        return {
          keys: async () => [...cache.keys()].map((url) => ({ url })),
          match: async (key: string) => (cache.has(href(key)) ? answer(cache.get(href(key))!) : undefined),
          put: async (key: string, response: { text: () => Promise<string> }) => {
            const text = await response.text();
            cache.set(href(key), text);
            steps.push(`put ${href(key)}`);
          },
          delete: async (key: string) => {
            steps.push(`delete ${href(key)}`);
            return cache.delete(href(key));
          },
        };
      },
    },
    fetch: async (url: string, init: RequestInit) => {
      const wanted = href(url).slice(ORIGIN.length);
      asked.push({ path: wanted, init });
      const text = server.get(wanted);
      if (text === undefined) throw new TypeError('Failed to fetch');
      return answer(text);
    },
  });
});

afterAll(() => {
  delete process.env.EXPO_BASE_URL;
  Object.assign(globals, before);
});

describe('keepThisVersion (#142)', () => {
  it('keeps every file of the running version, and the page last', async () => {
    const files = deploy('one', { runs: true });
    await keepThisVersion();
    // Its scope is `/app`, not the worker's own folder: the address is typed without the slash.
    expect(register).toHaveBeenCalledWith('/app/sw.js', { scope: '/app' });
    expect([...cache.keys()].sort()).toEqual([...files, PAGE].sort());
    expect(cache.get(PAGE)).toBe(server.get('/app/'));
    expect(steps.at(-1)).toBe(`put ${PAGE}`);
  });

  it('has each file checked against its hash, past the browser’s own copy', async () => {
    deploy('one', { runs: true });
    await keepThisVersion();
    // The page and the list always from the server: the browser's own copy may be another version's.
    for (const always of ['/app/', '/app/app-files.json']) {
      expect(asked.find(({ path: wanted }) => wanted === always)?.init).toEqual({ cache: 'no-store' });
    }
    const entry = '/app/_expo/static/js/web/entry-one.js';
    expect(asked.find(({ path: wanted }) => wanted === entry)?.init).toEqual({ cache: 'no-cache', integrity: `hash of ${entry}` });
  });

  it('drops what the app kept when it stood at the root (#229)', async () => {
    const atTheRoot = ['/kept-page', '/_expo/static/js/web/entry-zero.js', '/maplibre-gl-worker.mjs?v=6.1.0'].map(href);
    for (const url of atTheRoot) cache.set(url, 'from the root');
    const files = deploy('one', { runs: true });
    await keepThisVersion();
    expect([...cache.keys()].sort()).toEqual([...files, PAGE].sort());
  });

  it('asks again for nothing it has', async () => {
    deploy('one', { runs: true });
    await keepThisVersion();
    asked.length = 0;
    await keepThisVersion();
    expect(asked.map(({ path: wanted }) => wanted)).toEqual(['/app/', '/app/app-files.json']);
  });

  it('replaces another version’s files, once its own are all in', async () => {
    const old = deploy('one', { runs: true });
    await keepThisVersion();
    server.clear();
    const files = deploy('two', { runs: true });
    steps.length = 0;
    await keepThisVersion();
    expect([...cache.keys()].sort()).toEqual([...files, PAGE].sort());
    const firstDelete = steps.findIndex((step) => step.startsWith('delete'));
    expect(steps.indexOf(`put ${PAGE}`)).toBeLessThan(firstDelete);
    expect(old.some((url) => !cache.has(url))).toBe(true);
  });

  it('makes room first when the older version’s page is gone, so its files cannot be in the way', async () => {
    const old = deploy('one', { runs: true });
    await keepThisVersion();
    server.clear();
    deploy('two', { runs: true });
    await letGoOfAnotherVersion();
    steps.length = 0;
    await keepThisVersion();
    const gone = old.filter((url) => !cache.has(url));
    expect(gone).toHaveLength(2);
    expect(steps.slice(0, 2).sort()).toEqual(gone.map((url) => `delete ${url}`).sort());
    expect(steps.at(-1)).toBe(`put ${PAGE}`);
  });

  it('keeps no page while a file is missing, and picks up from there the next time', async () => {
    deploy('one', { runs: true });
    const missing = '/app/_expo/static/js/web/[id]-one.js';
    server.delete(missing);
    await keepThisVersion();
    expect(cache.has(PAGE)).toBe(false);
    server.set(missing, 'a page of one');
    asked.length = 0;
    await keepThisVersion();
    expect(cache.has(PAGE)).toBe(true);
    expect(asked.map(({ path: wanted }) => wanted)).toEqual(['/app/', '/app/app-files.json', missing]);
  });

  it('leaves a version it is not running to the next opening', async () => {
    deploy('one', { runs: true });
    await keepThisVersion();
    const kept = new Map(cache);
    deploy('two');
    await keepThisVersion();
    expect(cache).toEqual(kept);
  });

  it('keeps nothing when the list is another version’s than the page', async () => {
    deploy('two');
    const list = server.get('/app/app-files.json')!;
    deploy('one', { runs: true });
    server.set('/app/app-files.json', list);
    await keepThisVersion();
    expect(cache.size).toBe(0);
  });

  it('keeps nothing when only the styles are another version’s', async () => {
    deploy('one', { runs: true });
    server.set('/app/', server.get('/app/')!.replace(STYLE, '/app/_expo/static/css/b-0.css'));
    await keepThisVersion();
    expect(cache.size).toBe(0);
  });

  it('keeps no page that starts nothing, such as an error’s', async () => {
    deploy('one', { runs: true });
    server.set('/app/', '<!doctype html><title>Sorry</title>');
    await keepThisVersion();
    expect(cache.size).toBe(0);
  });

  it('keeps nothing in development', async () => {
    globals.__DEV__ = true;
    deploy('one', { runs: true });
    await keepThisVersion();
    expect(register).not.toHaveBeenCalled();
    expect(cache.size).toBe(0);
  });

  it('is silent in a browser without service workers, and without a network', async () => {
    await expect(keepThisVersion()).resolves.toBeUndefined();
    globals.navigator = {};
    await expect(keepThisVersion()).resolves.toBeUndefined();
  });
});

describe('letGoOfAnotherVersion (#142)', () => {
  it('drops the page of another version, so that it is not what opens offline once the tables have changed', async () => {
    deploy('one', { runs: true });
    await keepThisVersion();
    deploy('two', { runs: true });
    await letGoOfAnotherVersion();
    expect(cache.has(PAGE)).toBe(false);
  });

  it('leaves the running version’s own page', async () => {
    deploy('one', { runs: true });
    await keepThisVersion();
    await letGoOfAnotherVersion();
    expect(cache.has(PAGE)).toBe(true);
  });

  it('drops a kept page that starts nothing', async () => {
    deploy('one', { runs: true });
    cache.set(PAGE, '<!doctype html><title>Sorry</title>');
    await letGoOfAnotherVersion();
    expect(cache.has(PAGE)).toBe(false);
  });

  it('does not keep the logbook waiting for a browser’s cache that never answers', async () => {
    jest.useFakeTimers();
    try {
      globals.caches = { open: () => new Promise(() => {}) };
      let done = false;
      void letGoOfAnotherVersion().then(() => (done = true));
      await jest.advanceTimersByTimeAsync(3900);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('is silent in a browser that keeps nothing', async () => {
    await expect(letGoOfAnotherVersion()).resolves.toBeUndefined();
    globals.caches = undefined;
    await expect(letGoOfAnotherVersion()).resolves.toBeUndefined();
  });
});

describe('the service worker', () => {
  it('serves from the same cache, the same page', () => {
    const source = fs.readFileSync(path.join(__dirname, '../../public/sw.js'), 'utf8');
    expect(source).toContain(`const APP_CACHE = '${APP_CACHE}';`);
    expect(source).toContain(`const KEPT_PAGE = '${KEPT_PAGE}';`);
  });
});
