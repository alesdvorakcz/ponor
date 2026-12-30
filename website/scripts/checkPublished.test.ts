import { describe, expect, it } from 'vitest';

import { type Answer, problems } from './checkPublished.mjs';

const page = (path: string, more = '') =>
  `<head><link rel="canonical" href="https://ponor.app${path}"/><link rel="stylesheet" href="/assets/root-1.css"/></head><body>${more}<script src="/assets/entry-2.js"></script></body>`;
const MAIL = '<a href="mailto:support@ponor.app">support@ponor.app</a>';
const html = (body: string, headers: Record<string, string> = {}): Answer => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body });

const right = (): Record<string, Answer> => ({
  '/about': html(page('/about')),
  '/support': html(page('/support', MAIL)),
  '/assets/root-1.css': { status: 200, headers: { 'content-type': 'text/css' }, body: '' },
  '/assets/entry-2.js': { status: 200, headers: { 'content-type': 'text/javascript' }, body: '' },
  '/app/': html('<div id="root">', { 'cross-origin-opener-policy': 'same-origin' }),
});
const found = (answers: Record<string, Answer>, tries = 1) => {
  const asked: string[] = [];
  const ask = (address: string) => {
    asked.push(address);
    return Promise.resolve(answers[address] ?? { status: 404, headers: {}, body: '' });
  };
  return problems({ pages: ['/about', '/support'], mail: ['/support'], ask, tries, pause: 0 }).then((said) => ({ said, asked }));
};

describe('what is asked of ponor.app once the website is on it (#181)', () => {
  it('has nothing to say when all of it is right, and asks for every file once', async () => {
    const { said, asked } = await found(right());
    expect(said).toEqual([]);
    expect(asked.sort()).toEqual(Object.keys(right()).sort());
  });

  it.each<[string, string, Answer, RegExp]>([
    ['a page the app answers', '/about', html('<div id="root">'), /^\/about is not the website’s page/],
    ['a page that is not there', '/about', { status: 404, headers: {}, body: '' }, /^\/about is not the website’s page \(404\)/],
    ['a page kept from search engines', '/about', html(page('/about'), { 'x-robots-tag': 'noindex' }), /^\/about is kept from search engines/],
    ['an address rewritten on the way', '/support', html(page('/support', '<a href="/cdn-cgi/l/email-protection#1">[email protected]</a>')), /^\/support came changed/],
    ['a script put in on the way', '/about', html(page('/about', '<script src="https://static.cloudflareinsights.com/beacon.min.js"></script>')), /^\/about came changed/],
    ['a page without the address to write to', '/support', html(page('/support')), /^\/support has no address to write to/],
    ['a file that is not there', '/assets/entry-2.js', html('<div id="root">'), /^\/assets\/entry-2\.js is not the file/],
    ['an app that is gone', '/app/', html(page('/app/')), /^\/app\/ is not the app/],
  ])('says so of %s', async (_what, address, answer, problem) => {
    const { said } = await found({ ...right(), [address]: answer });
    expect(said).toEqual([expect.stringMatching(problem)]);
  });

  it('asks again before it says so: a deploy takes a while to be everywhere', async () => {
    const answers = right();
    const late = answers['/about'];
    let times = 0;
    const ask = (address: string) => Promise.resolve(address === '/about' && (times += 1) < 3 ? html('<div id="root">') : (answers[address] ?? late!));
    expect(await problems({ pages: ['/about'], mail: [], ask, tries: 3, pause: 0 })).toEqual([]);
    expect(times).toBe(3);
  });
});
