import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { keepApp } from './keepApp.mjs';

interface Route {
  id: string;
  pattern: string;
  script?: string | null;
}
const SITE: Route = { id: 'r1', pattern: 'ponor.app/site/*', script: 'ponor-website' };
const ROOT: Route = { id: 'r9', pattern: 'ponor.app/*', script: 'ponor-website' };
const app = (script?: string | null): Route[] => [{ id: 'r2', pattern: 'ponor.app/app', script }, { id: 'r3', pattern: 'ponor.app/app/*', script }];

/** Cloudflare with these routes: what it was told to change, and what is there afterwards. */
function cloudflare(routes: Route[], { zones = [{ id: 'z1' }], deaf = false } = {}) {
  const told: string[] = [];
  const now = [...routes];
  const ask = async (method: string, path: string, body?: { pattern: string }) => {
    if (path === '/zones?name=ponor.app') return zones;
    if (!path.startsWith('/zones/z1/workers/routes')) throw new Error(`asked for ${path}`);
    if (method === 'GET') return now;
    told.push(`${method} ${body === undefined ? path.split('/').at(-1) : JSON.stringify(body)}`);
    if (method === 'POST' && !deaf) now.push({ id: 'new', pattern: body?.pattern ?? '' });
    if (method === 'DELETE') now.splice(now.findIndex(({ id }) => path.endsWith(`/${id}`)), 1);
    return {};
  };
  return { ask, told, now };
}

describe('the app’s addresses, kept from the website (#181)', () => {
  it('makes both where there are none, without a Worker', async () => {
    const { ask, told } = cloudflare([SITE]);
    expect(await keepApp({ ask })).toEqual(['ponor.app/app is made, without a Worker', 'ponor.app/app/* is made, without a Worker']);
    expect(told).toEqual(['POST {"pattern":"ponor.app/app"}', 'POST {"pattern":"ponor.app/app/*"}']);
  });

  it('makes the one that is missing', async () => {
    const { ask, told } = cloudflare([SITE, ...app().slice(0, 1)]);
    await keepApp({ ask });
    expect(told).toEqual(['POST {"pattern":"ponor.app/app/*"}']);
  });

  it.each([undefined, null, ''])('changes nothing when both are there (a Worker written as %j)', async (script) => {
    const { ask, told } = cloudflare([SITE, ...app(script), ROOT]);
    expect(await keepApp({ ask })).toEqual(['ponor.app/app and ponor.app/app/* are there, without a Worker']);
    expect(told).toEqual([]);
  });

  it.each([
    ['one of them', [SITE, ...app('ponor-website')]],
    ['a closer one', [SITE, ...app(), { id: 'r4', pattern: 'ponor.app/app/site/*', script: 'other' }]],
  ])('stops when %s has a Worker, and changes nothing', async (_what, routes) => {
    const { ask, told } = cloudflare(routes);
    await expect(keepApp({ ask })).rejects.toThrow(/^ponor\.app\/app\S* has a Worker/);
    expect(told).toEqual([]);
  });

  it('stops when what it made is not there', async () => {
    const { ask } = cloudflare([SITE], { deaf: true });
    await expect(keepApp({ ask })).rejects.toThrow('ponor.app/app was made and is not there');
  });

  it('stops when the token does not see the domain', async () => {
    await expect(keepApp({ ask: cloudflare([], { zones: [] }).ask })).rejects.toThrow('The token does not see ponor.app');
  });

  it('gives the root back, and nothing else', async () => {
    const { ask, told, now } = cloudflare([SITE, ...app(), ROOT]);
    expect(await keepApp({ ask, back: true })).toEqual(['ponor.app/* is taken away: the root is the app’s again']);
    expect(told).toEqual(['DELETE r9']);
    expect(now).toEqual([SITE, ...app()]);
    expect(await keepApp({ ask, back: true })).toEqual(['ponor.app/* is not there: the root is the app’s']);
  });
});

describe('the order of the deploy (#181)', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/website.yml', import.meta.url), 'utf8');
  const steps = workflow.split(/\n {6}- /).slice(1);
  const at = (what: string) => steps.findIndex((step) => step.includes(what));

  it('keeps the app’s addresses before the website is put up, asks for the app after, and gives the root back when it is gone', () => {
    const order = [at('run: node scripts/keepApp.mjs\n'), at('wrangler deploy'), at('checkPublished.mjs https://ponor.app --app'), at('keepApp.mjs --back'), at('checkPublished.mjs https://ponor.app\n')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    expect(steps[order[2]!]).toContain('id: app');
    // Not for an app that is broken for a reason of its own, which giving the root back would not mend.
    expect(steps[order[3]!]).toContain("if: failure() && steps.app.outputs.code == '3'");
  });

  it('touches the routes of ponor.app from `main` alone', () => {
    for (const step of steps.filter((one) => one.includes('scripts/keepApp.mjs') || one.includes('checkPublished.mjs'))) {
      expect(step).toMatch(/github\.event_name == 'push'|steps\.app\.outputs/);
    }
  });
});
