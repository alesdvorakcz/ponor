import { createHash } from 'node:crypto';

import { describe, expect, inject, it } from 'vitest';

import { sessionCheck, sessionKey } from '../app/session';
import { ENDS, FAKE_KEY, HOSTILE, idOf } from './fakeCatalogue';

const website = inject('website');
const preview = inject('preview');
const catalogue = inject('catalogue');

const ask = (path: string, init: RequestInit = {}) => fetch(website + path, { redirect: 'manual', ...init });
const asked = async (): Promise<string[]> => (await fetch(`${catalogue}/asked`)).json() as Promise<string[]>;

const KEPT = { 'cloudflare-cdn-cache-control': 'public, max-age=600, stale-if-error=86400', 'cache-control': 'public, max-age=0' };
const NOT_KEPT = { 'cloudflare-cdn-cache-control': 'no-store', 'cache-control': 'no-store' };
const FULL = `/site/ss-kelpstone-${ENDS.full}`;

/** The table of the plan's task 5, asked of the page and of what a click inside the website asks for. */
const TABLE: [what: string, path: string, status: number, headers: Record<string, string>][] = [
  ['a site', FULL, 200, KEPT],
  ['a site with nothing but a name', `/site/skola-${ENDS.bare}`, 200, KEPT],
  ['a site without a name, at its end alone', `/site/${ENDS.nameless}`, 200, KEPT],
  ['a merged site', `/site/anything-${ENDS.merged}`, 301, KEPT],
  ['a site that is gone', `/site/anything-${ENDS.gone}`, 410, KEPT],
  ['a site nobody has', `/site/anything-${ENDS.nobody}`, 404, KEPT],
  ['an address without an end', '/site/ss-kelpstone', 404, KEPT],
  ['an address of nothing', '/nothing', 404, KEPT],
  ['the front page', '/', 200, KEPT],
  ['a server that fails', `/site/x-${ENDS.broken}`, 503, NOT_KEPT],
  ['an answer that cannot be read', `/site/x-${ENDS.unreadable}`, 503, NOT_KEPT],
];

describe('what the website answers (#181)', () => {
  it.each(TABLE)('%s: %s is %i', async (_what, path, status, headers) => {
    const page = await ask(path);
    expect(page.status).toBe(status);
    expect(Object.fromEntries(page.headers)).toMatchObject({
      ...headers,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    });
    // One kept page serves every address the Worker answers at, so the address asked must not decide this.
    expect(page.headers.has('x-robots-tag')).toBe(false);
    if (status !== 301) expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');

    const inside = await ask(path === '/' ? '/_.data' : `${path}.data`);
    // React Router tells a redirect to its own script as 202.
    expect(inside.status).toBe(status === 301 ? 202 : status);
    expect(Object.fromEntries(inside.headers)).toMatchObject(headers);
  });

  it.each(TABLE)('keeps search engines away from a preview: %s', async (_what, path, status) => {
    const page = await fetch(preview + path, { redirect: 'manual' });
    expect(page.status).toBe(status);
    expect(page.headers.get('x-robots-tag')).toBe('noindex');
  });

  it.each([
    ['another name', `/site/another-name-${ENDS.full}`],
    ['no name', `/site/${ENDS.full}`],
    ['the whole id', `/site/${idOf(ENDS.full)}`],
    ['capitals', FULL.toUpperCase()],
    ['a slash at the end', `${FULL}/`],
    ['a place merged into it', `/site/${ENDS.merged}`],
  ])('leads from %s to the right address in one step', async (_what, path) => {
    const answer = await ask(path);
    expect(answer.status).toBe(301);
    expect(answer.headers.get('location')).toBe(FULL);
  });

  it('answers at the right address whatever is asked behind it', async () => {
    expect((await ask(`${FULL}?utm_source=x`)).status).toBe(200);
    expect((await ask(`${FULL}.data?_routes=routes%2Fsite`)).status).toBe(200);
  });

  it('does not ask the catalogue for an address without an end', async () => {
    const before = (await asked()).length;
    for (const path of ['/site/ss-kelpstone', '/site/', '/site', '/nothing', '/site/a/b', '/site/%E0%A4%A']) {
      expect([path, (await ask(path)).status]).toEqual([path, 404]);
    }
    // The other test files ask about places there are, at the same time.
    const known: string[] = Object.values(ENDS);
    expect((await asked()).slice(before).filter((end) => !known.includes(end))).toEqual([]);
  });

  it('gives up on a catalogue that says nothing in under 9 seconds', async () => {
    const started = Date.now();
    const answer = await ask(`/site/x-${ENDS.silent}`);
    expect(answer.status).toBe(503);
    expect(Object.fromEntries(answer.headers)).toMatchObject(NOT_KEPT);
    expect(Date.now() - started).toBeLessThan(9_000);
  }, 12_000);

  it.each([FULL, `/site/hostile-${ENDS.hostile}`, `/site/x-${ENDS.gone}`, '/nothing'])(
    'runs only the scripts %s was written with',
    async (path) => {
      const answer = await ask(path);
      const html = await answer.text();
      const policy = answer.headers.get('content-security-policy') ?? '';
      const inline = [...html.matchAll(/<script(?![^>]*(?:\ssrc=|ld\+json))[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? '');
      expect(inline.length).toBeGreaterThan(0);
      for (const script of inline.filter((one) => one !== '')) {
        expect(policy).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`);
      }
      expect(policy).not.toMatch(/unsafe|nonce/);
      expect(html).not.toContain('nonce');
      expect(html).not.toMatch(/\sstyle="/);
    },
  );

  it('shows a script in a description as text', async () => {
    const answer = await ask(`/site/hostile-${ENDS.hostile}`);
    const html = await answer.text();
    expect(html).not.toContain(HOSTILE);
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(answer.headers.get('content-security-policy')).not.toContain(createHash('sha256').update('alert(1)').digest('base64'));
  });

  it('has the place in the HTML it sends', async () => {
    const html = await (await ask(FULL)).text();
    expect(html).toContain('SS Kelpstone');
    expect(html).toContain('A made-up wreck.');
  });

  /** Since the root has something to say of its own, a click inside the website leaves it out, and says so in the address. */
  it('answers a click with the page’s own part, and keeps it as long', async () => {
    const [whole, part] = [await ask('/search.data?q=stone'), await ask(`/search.data?q=stone&_routes=${encodeURIComponent('routes/search')}`)];
    expect([part.status, part.headers.get('cloudflare-cdn-cache-control')]).toEqual([whole.status, whole.headers.get('cloudflare-cdn-cache-control')]);
    const said = await part.text();
    expect(said).toContain('dive sites');
    expect(said).not.toContain(FAKE_KEY);
    const site = await ask(`${FULL}.data?_routes=${encodeURIComponent('routes/site')}`);
    expect([site.status, (await site.text()).includes('SS Kelpstone')]).toEqual([200, true]);
  });

  it('never says who made a place', async () => {
    for (const [, path] of TABLE) {
      for (const address of [path, `${path}.data`]) {
        const answer = await ask(address);
        expect(JSON.stringify([...answer.headers]) + (await answer.text())).not.toContain('created_by');
      }
    }
  });

  /** The browser of a signed-in diver asks for their dives itself, with what the app has in its own files too: the address and the public key. */
  it('tells a page where a diver’s own dives are, and looks for a session before anything is painted', async () => {
    const answer = await ask(FULL);
    const html = await answer.text();
    const policy = answer.headers.get('content-security-policy') ?? '';
    expect(html).toContain(FAKE_KEY);
    expect(/connect-src ([^;]*)/.exec(policy)?.[1]?.split(' ')).toEqual(["'self'", 'https://tiles.openfreemap.org', new URL(catalogue).origin]);

    const check = sessionCheck(sessionKey(catalogue));
    const head = html.slice(0, html.indexOf('<body'));
    expect(head).toContain(`<script>${check}</script>`);
    expect(head.indexOf(check)).toBeLessThan(head.indexOf('rel="stylesheet"'));
    expect(policy).toContain(createHash('sha256').update(check).digest('base64'));
  });
});
