import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { askCatalogue, type CatalogueEnv, CatalogueUnavailable } from './catalogue';

const KEY = 'sb_test_the-key';
let server: Server | null = null;

/** A Supabase of one answer, on a free port of this machine. */
async function answering(handle: (request: IncomingMessage, body: string, response: ServerResponse) => void): Promise<CatalogueEnv> {
  const started = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => (body += String(part)));
    request.on('end', () => handle(request, body, response));
  });
  server = started;
  await new Promise<void>((done) => started.listen(0, '127.0.0.1', done));
  return { SUPABASE_URL: `http://127.0.0.1:${(started.address() as AddressInfo).port}`, SUPABASE_ANON_KEY: KEY };
}

/** What was thrown, held to say nothing of where the catalogue is or what opens it. */
async function refusal(asked: Promise<unknown>, env: CatalogueEnv): Promise<CatalogueUnavailable> {
  const error = await asked.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(CatalogueUnavailable);
  const said = `${String(error)} ${(error as Error).stack ?? ''} ${JSON.stringify(error)} ${String((error as Error).cause)}`;
  expect(said).not.toContain(KEY);
  expect(said).not.toContain(new URL(env.SUPABASE_URL).host);
  return error as CatalogueUnavailable;
}

afterEach(() => {
  vi.useRealTimers();
  server?.closeAllConnections();
  server?.close();
  server = null;
});

describe('asking the catalogue (#181)', () => {
  it('asks a function by its name, with the key as supabase-js sends it', async () => {
    const asked: unknown[] = [];
    const env = await answering((request, body, response) => {
      asked.push([request.method, request.url, request.headers.apikey, request.headers.authorization, request.headers['content-type'], JSON.parse(body)]);
      response.setHeader('Content-Type', 'application/json').end('{"state":"gone"}');
    });
    expect(await askCatalogue(env, 'website_site', { p_end: '0199aa00bbcc' })).toEqual({ state: 'gone' });
    expect(asked).toEqual([
      ['POST', '/rest/v1/rpc/website_site', KEY, `Bearer ${KEY}`, 'application/json', { p_end: '0199aa00bbcc' }],
    ]);
  });

  it('hands null on: nobody has the place', async () => {
    const env = await answering((_request, _body, response) => response.end('null'));
    expect(await askCatalogue(env, 'website_site', {})).toBeNull();
  });

  it.each([
    ['a refusal', 500, '{"message":"broken"}'],
    ['a function that is not there yet', 404, '{"code":"PGRST202"}'],
    ['a page instead of an answer', 200, '<!doctype html>'],
    ['nothing at all', 200, ''],
  ])('says so on %s', async (_what, status, body) => {
    const env = await answering((_request, _body, response) => response.writeHead(status).end(body));
    expect((await refusal(askCatalogue(env, 'website_site', {}), env)).message).toContain('website_site');
  });

  it('says so when nobody is there, or the address is none', async () => {
    const env = await answering(() => undefined);
    server?.close();
    await new Promise((done) => setTimeout(done, 20));
    await refusal(askCatalogue({ ...env, SUPABASE_URL: 'http://127.0.0.1:1' }, 'website_site', {}), { ...env, SUPABASE_URL: 'http://127.0.0.1:1' });
    await refusal(askCatalogue({ SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined } as never, 'website_site', {}), env);
  });

  it.each([
    ['never answers', (_response: ServerResponse) => undefined],
    ['stops in the middle', (response: ServerResponse) => void response.writeHead(200).write('{"state":')],
  ])('waits 8 seconds for one that %s, and no longer', async (_what, answer) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let reached = () => undefined as void;
    const arrived = new Promise<void>((done) => (reached = done));
    const env = await answering((_request, _body, response) => {
      answer(response);
      reached();
    });
    let settled = false;
    const asked = askCatalogue(env, 'website_site', {}).finally(() => (settled = true));
    const said = refusal(asked, env);
    await arrived;
    await vi.advanceTimersByTimeAsync(7_900);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await said;
  });
});
