import { describe, expect, it } from 'vitest';

import { type Answer, problems } from './checkPublished.mjs';

const TITLES: Record<string, string> = { '/about': 'What is Ponor', '/support': 'Contact', '/regions': 'regions', '/search?q=reef': 'dive sites', '/region/red-sea': 'Red Sea', '/site/x-1': 'X' };
const page = (path: string, more = '', { title = TITLES[path], entry = 'entry-2' } = {}) =>
  `<head><link rel="canonical" href="https://ponor.app${path}"/><link rel="stylesheet" href="/assets/root-1.css"/></head><body><h1 class="title">${title}</h1>${more}<script src="/assets/${entry}.js"></script></body>`;
const APP_HEADERS = { 'cross-origin-opener-policy': 'same-origin' };
const MAIL = '<a href="mailto:support@ponor.app">support@ponor.app</a>';
const html = (body: string, headers: Record<string, string> = {}): Answer => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body });

const right = (): Record<string, Answer> => ({
  '/about': html(page('/about')),
  '/support': html(page('/support', MAIL)),
  '/assets/root-1.css': { status: 200, headers: { 'content-type': 'text/css' }, body: '' },
  '/assets/entry-2.js': { status: 200, headers: { 'content-type': 'text/javascript' }, body: '' },
  '/app/': html('<div id="root"><script src="/app/_expo/static/js/web/entry-3.js" defer></script>', APP_HEADERS),
  '/app/_expo/static/js/web/entry-3.js': { status: 200, headers: { 'content-type': 'application/javascript' }, body: '' },
  '/': { status: 302, headers: { location: '/app/' }, body: '' },
  '/regions': html(page('/regions', '<a href="/region/red-sea">Red Sea</a><a href="/region/zeeland">Zeeland</a>')),
  '/region/red-sea': html(page('/region/red-sea', '<a href="/site/x-1">X</a>')),
  '/site/x-1': html(page('/site/x-1')),
  '/search?q=reef': html(page('/search?q=reef').replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex"/>')),
  '/places.json': { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' },
});
const PAGES = ['/about', '/support', '/search?q=reef'].map((path) => ({ path, title: TITLES[path] ?? '', mail: path === '/support', hidden: path.startsWith('/search') }));
const TRAIL = { from: { path: '/regions', title: 'regions' }, links: ['/region/', '/site/'] };
const FILES = ['/places.json'];
/** The files of the build that was just published. */
const isBuilt = (file: string) => ['/assets/root-1.css', '/assets/entry-2.js'].includes(file);
const found = (answers: Record<string, Answer>, tries = 1) => {
  const asked: string[] = [];
  const ask = (address: string) => {
    asked.push(address);
    return Promise.resolve(answers[address] ?? { status: 404, headers: {}, body: '' });
  };
  return problems({ pages: PAGES, trail: TRAIL, files: FILES, isBuilt, ask, tries, pause: 0 }).then((said) => ({ said, asked }));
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
    ['a page with nothing on it', '/about', html(page('/about', '', { title: '' })), /^\/about does not say What is Ponor/],
    ['a page of the version before', '/about', html(page('/about', '', { entry: 'entry-1' })), /^\/about is another version’s: it asks for \/assets\/entry-1\.js/],
    ['a file that is not there', '/assets/entry-2.js', html('<div id="root">'), /^\/assets\/entry-2\.js is not the file/],
    ['an app that is gone', '/app/', html(page('/app/')), /^\/app\/ is not the app/],
    ['an app without its script', '/app/', html('<div id="root">', APP_HEADERS), /^\/app\/ is not the app/],
    ['an app whose script is not there', '/app/_expo/static/js/web/entry-3.js', html('<div id="root">'), /^\/app\/_expo\/static\/js\/web\/entry-3\.js is not the file/],
    ['a search offered to search engines', '/search?q=reef', html(page('/search?q=reef')), /^\/search\?q=reef is offered to search engines/],
    ['a list with nothing in it', '/regions', html(page('/regions')), /^\/regions leads to no \/region\//],
    ['a place whose page is the app’s', '/site/x-1', html('<div id="root">'), /^\/site\/x-1 is not the website’s page/],
    ['the places that do not come', '/places.json', html('<div id="root">'), /^\/places\.json is not the file/],
    ['a front door that no longer leads to the app', '/', { status: 404, headers: {}, body: '' }, /^\/ does not lead to the app \(404\)/],
  ])('says so of %s', async (_what, address, answer, problem) => {
    const { said } = await found({ ...right(), [address]: answer });
    expect(said).toEqual([expect.stringMatching(problem)]);
  });

  it('asks again before it says so: a deploy takes a while to be everywhere', async () => {
    const answers = right();
    const late = answers['/about'];
    let times = 0;
    const ask = (address: string) => Promise.resolve(address === '/about' && (times += 1) < 3 ? html('<div id="root">') : (answers[address] ?? late!));
    expect(await problems({ pages: PAGES, trail: TRAIL, files: FILES, isBuilt, ask, tries: 3, pause: 0 })).toEqual([]);
    expect(times).toBe(3);
  });

  it('asks again when the connection fails, and says so when it keeps failing', async () => {
    const answers = right();
    let times = 0;
    const ask = (address: string) => (address === '/about' && (times += 1) < 2 ? Promise.reject(new Error('fetch failed')) : Promise.resolve(answers[address]!));
    expect(await problems({ pages: PAGES, trail: TRAIL, files: FILES, isBuilt, ask, tries: 2, pause: 0 })).toEqual([]);
    const cut = (address: string) => (address === '/about' ? Promise.reject(new Error('fetch failed')) : Promise.resolve(answers[address]!));
    expect(await problems({ pages: PAGES, trail: TRAIL, files: FILES, isBuilt, ask: cut, tries: 2, pause: 0 })).toEqual(['/about did not answer: fetch failed']);
  });
});
