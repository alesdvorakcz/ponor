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

  const line = (step: string | undefined, key: string) => new RegExp(`^ {8}${key}: (.*)$`, 'm').exec(step ?? '')?.[1];

  it('keeps the app’s addresses before the website is put up, asks for the app after, and gives the root back when it is gone', () => {
    const order = [at('run: node scripts/keepApp.mjs\n'), at('wrangler deploy'), at('checkPublished.mjs https://ponor.app --app'), at('keepApp.mjs --back'), at('checkPublished.mjs https://ponor.app\n')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const [keep, publish, check, back] = order.map((one) => steps[one]);
    expect(line(keep, 'if')).toBe("env.PUBLISH == 'true' && env.LIVE == 'true'");
    expect([line(publish, 'id'), line(check, 'id')]).toEqual(['publish', 'app']);
    // Asked also when putting it up failed: the root may have been taken before that.
    expect(line(check, 'if')).toBe("${{ !cancelled() && steps.publish.outcome != 'skipped' && env.PUBLISH == 'true' && env.LIVE == 'true' }}");
    // Not for an app that is broken for a reason of its own, which giving the root back would not mend.
    expect(line(back, 'if')).toBe("failure() && steps.app.outputs.code == '3'");
    for (const step of [keep, back]) expect(step).toMatch(/^ {10}CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_WORKERS_TOKEN \}\}$/m);
  });

  // Cut short between the two, nobody would ask for the app and nobody would give the root back.
  it('is not cut short on `main` by the next one', () => {
    expect(workflow).toContain("\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n");
  });

  it('touches the routes of ponor.app from `main` alone', () => {
    for (const step of steps.filter((one) => one.includes('scripts/keepApp.mjs') || one.includes('checkPublished.mjs'))) {
      expect(step).toMatch(/env\.LIVE == 'true'|steps\.app\.outputs/);
    }
    // By hand the run can be of any branch, and then nothing of it goes anywhere.
    expect(workflow).toContain("\n      LIVE: ${{ github.event_name != 'pull_request' && github.ref == 'refs/heads/main' }}\n");
    expect(workflow).toContain("\n      PUBLISH: ${{ secrets.CLOUDFLARE_WORKERS_TOKEN != '' && (github.event_name == 'pull_request' || github.ref == 'refs/heads/main') }}\n");
  });

  // The folder is put up whole: one without the pictures takes those that are up away (#181).
  it('draws the sites’ pictures before the website is put up, all of them for `main`', () => {
    const [draw, publish] = [at('scripts/drawPictures.mjs'), at('wrangler deploy')];
    expect([draw > at('run: npm run build'), draw < publish]).toEqual([true, true]);
    expect(line(steps[draw], 'if')).toBe("env.PUBLISH == 'true'");
    expect(line(steps[draw], 'run')).toBe("node scripts/drawPictures.mjs ${{ github.event_name == 'pull_request' && '--some' || '' }}");
  });

  // GitHub turns a workflow with a schedule off when nothing has changed for sixty days, and with it in here a push might publish nothing.
  it('is started once a week by another workflow', () => {
    expect(workflow).not.toContain('schedule:');
    expect(workflow).toMatch(/\n {2}workflow_dispatch:\n/);
    const weekly = readFileSync(new URL('../../.github/workflows/website-weekly.yml', import.meta.url), 'utf8');
    expect(weekly).toMatch(/\non:\n {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \d'\n/);
    // Less, and it could not start the other one.
    expect(weekly).toMatch(/\npermissions:\n(?: {2}#.*\n)* {2}actions: write\n/);
    expect(weekly).toContain('gh workflow run website.yml --repo "$GITHUB_REPOSITORY" --ref main\n');
  });
});
