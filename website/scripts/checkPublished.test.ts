import { describe, expect, inject, it } from 'vitest';

import { type Answer, appProblems, codeOf, problems } from './checkPublished.mjs';

const NOTHING = 'There is nothing at this address';

const TITLES: Record<string, string> = { '/': '3 dive sites in 2 countries', '/about': 'What is Ponor', '/support': 'Contact', '/regions': 'regions', '/search?q=reef': 'dive sites', '/region/red-sea': 'Red Sea', '/site/x-1': 'X' };
const page = (path: string, more = '', { title = TITLES[path], entry = 'entry-2' } = {}) =>
  `<head><link rel="canonical" href="https://ponor.app${path}"/><link rel="stylesheet" href="/assets/root-1.css"/></head><body><h1 class="title">${title}</h1>${more}<script src="/assets/${entry}.js"></script></body>`;
const APP_HEADERS = { 'cross-origin-opener-policy': 'same-origin' };
const MAIL = '<a href="mailto:support@ponor.app">support@ponor.app</a>';
const html = (body: string, headers: Record<string, string> = {}): Answer => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body });

const file = (type: string, body = ''): Answer => ({ status: 200, headers: { 'content-type': type }, body });
const leads = (location: string): Answer => ({ status: 302, headers: { location }, body: '' });
const APP = html('<div id="root"><script src="/app/_expo/static/js/web/entry-3.js" defer></script>', APP_HEADERS);

const rightApp = (): Record<string, Answer> => ({
  '/': html(page('/')),
  '/app': leads('/app/'),
  '/app?x=1': leads('/app/?x=1'),
  '/app/': APP,
  '/app/settings': APP,
  '/app/_expo/static/js/web/entry-3.js': file('application/javascript'),
});
const right = (): Record<string, Answer> => ({
  '/': html(page('/')),
  '/about': html(page('/about')),
  '/support': html(page('/support', MAIL)),
  '/assets/root-1.css': { status: 200, headers: { 'content-type': 'text/css' }, body: '' },
  '/assets/entry-2.js': { status: 200, headers: { 'content-type': 'text/javascript' }, body: '' },
  '/regions': html(page('/regions', '<a href="/region/red-sea">Red Sea</a><a href="/region/zeeland">Zeeland</a>')),
  '/region/red-sea': html(page('/region/red-sea', '<a href="/site/x-1">X</a>')),
  '/site/x-1': html(page('/site/x-1', '<meta property="og:image" content="https://ponor.app/pictures/x-1.png"/>')),
  '/pictures/x-1.png': file('image/png'),
  '/search?q=reef': html(page('/search?q=reef').replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex"/>')),
  '/places.json': file('application/json', '{"sites":[["/site/x-1"],["/site/y-2"]]}'),
  '/centres.json': file('application/json', '{"centres":[]}'),
  '/nobody-has-this': { ...html(`<h1>${NOTHING}</h1>`), status: 404 },
  '/robots.txt': file('text/plain', 'Allow: /\nSitemap: https://ponor.app/sitemap.xml\n'),
  '/sitemap.xml': file('application/xml', '<urlset><url><loc>https://ponor.app/</loc></url><url><loc>https://ponor.app/site/x-1</loc></url><url><loc>https://ponor.app/site/y-2</loc></url></urlset>'),
  '/mail/icon.png': leads('/app/mail/icon.png'),
  '/app/mail/icon.png': file('image/png'),
});
const PAGES = ['/', '/about', '/support', '/search?q=reef'].map((path) => ({ path, title: TITLES[path] ?? '', mail: path === '/support', hidden: path.startsWith('/search') }));
const TRAIL = { from: { path: '/regions', title: 'regions' }, links: ['/region/', '/site/'] };
const FILES = ['/app/mail/icon.png'];
/** The files of the build that was just published. */
const isBuilt = (file: string) => ['/assets/root-1.css', '/assets/entry-2.js'].includes(file);
const found = (answers: Record<string, Answer>, tries = 1) => {
  const asked: string[] = [];
  const ask = (address: string) => {
    asked.push(address);
    return Promise.resolve(answers[address] ?? { status: 404, headers: {}, body: '' });
  };
  return problems({ pages: PAGES, trails: [TRAIL], files: FILES, nothing: NOTHING, isBuilt, ask, tries, pause: 0 }).then((said) => ({ said, asked }));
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
    ['a site without its own picture', '/pictures/x-1.png', leads('/assets/share-1.png'), /^\/pictures\/x-1\.png is not the file \(302\)/],
    ['a search offered to search engines', '/search?q=reef', html(page('/search?q=reef')), /^\/search\?q=reef is offered to search engines/],
    ['a list with nothing in it', '/regions', html(page('/regions')), /^\/regions leads to no \/region\//],
    ['a place whose page is the app’s', '/site/x-1', html('<div id="root">'), /^\/site\/x-1 is not the website’s page/],
    ['the places that do not come', '/places.json', html('<div id="root">'), /^\/places\.json is not the file/],
    ['a root that is still the app’s', '/', leads('/app/'), /^\/ is not the website’s page \(302\)/],
    ['an address nobody has that the app answers', '/nobody-has-this', leads('/app/nobody-has-this'), /^\/nobody-has-this is not the website’s own 404 \(302\)/],
    ['the dive centres that do not come', '/centres.json', html('<div id="root">'), /^\/centres\.json is not the file/],
    ['robots who are not told of the sitemap', '/robots.txt', file('text/plain', 'Allow: /'), /^\/robots\.txt does not name the sitemap/],
    ['a sitemap with a site too few', '/sitemap.xml', file('application/xml', '<loc>https://ponor.app/site/x-1</loc>'), /^\/sitemap\.xml has 1 sites, and \/places\.json 2/],
    ['a sitemap that does not come', '/sitemap.xml', { status: 503, headers: {}, body: '' }, /^\/sitemap\.xml is not there \(503\)/],
    ['an old mail’s picture that leads nowhere', '/mail/icon.png', { status: 404, headers: {}, body: '' }, /^\/mail\/icon\.png does not lead to \/app\/mail\/icon\.png/],
    ['an old mail’s picture that is gone', '/app/mail/icon.png', html('<div id="root">'), /^\/app\/mail\/icon\.png is not the file/],
  ])('says so of %s', async (_what, address, answer, problem) => {
    const { said } = await found({ ...right(), [address]: answer });
    expect(said).toEqual([expect.stringMatching(problem)]);
  });

  it('asks again before it says so: a deploy takes a while to be everywhere', async () => {
    const answers = right();
    const late = answers['/about'];
    let times = 0;
    const ask = (address: string) => Promise.resolve(address === '/about' && (times += 1) < 3 ? html('<div id="root">') : (answers[address] ?? late!));
    expect(await problems({ pages: PAGES, trails: [TRAIL], files: FILES, nothing: NOTHING, isBuilt, ask, tries: 3, pause: 0 })).toEqual([]);
    expect(times).toBe(3);
  });

  it('asks again when the connection fails, and says so when it keeps failing', async () => {
    const answers = right();
    let times = 0;
    const ask = (address: string) => (address === '/about' && (times += 1) < 2 ? Promise.reject(new Error('fetch failed')) : Promise.resolve(answers[address]!));
    expect(await problems({ pages: PAGES, trails: [TRAIL], files: FILES, nothing: NOTHING, isBuilt, ask, tries: 2, pause: 0 })).toEqual([]);
    const cut = (address: string) => (address === '/about' ? Promise.reject(new Error('fetch failed')) : Promise.resolve(answers[address]!));
    expect(await problems({ pages: PAGES, trails: [TRAIL], files: FILES, nothing: NOTHING, isBuilt, ask: cut, tries: 2, pause: 0 })).toEqual(['/about did not answer: fetch failed']);
  });
});

describe('what is asked of the app once the website has the root (#181)', () => {
  const foundOfApp = (answers: Record<string, Answer>, tries = 1) => appProblems({ nothing: NOTHING, ask: (address) => Promise.resolve(answers[address] ?? { status: 404, headers: {}, body: '' }), tries, pause: 0 });

  it('has nothing to say when the app is there', async () => {
    expect(await foundOfApp(rightApp())).toEqual([]);
  });

  it.each<[string, string, Answer, RegExp]>([
    ['an app the website answers for', '/app/', { status: 404, headers: {}, body: `<h1>${NOTHING}</h1>` }, /^The website answers for the app: \/app\/$/],
    ['a page of the app’s that is gone', '/app/settings', html(page('/app/settings')), /^\/app\/settings is not the app/],
    ['an app without its script', '/app/', html('<div id="root">', APP_HEADERS), /^\/app\/ is not the app/],
    ['an app without its isolation', '/app/', { ...APP, headers: {} }, /^\/app\/ is not the app/],
    ['an app whose script is not there', '/app/_expo/static/js/web/entry-3.js', html('<div id="root">'), /^\/app\/_expo\/static\/js\/web\/entry-3\.js is not the file/],
    ['an address without the slash that leads nowhere', '/app', { status: 404, headers: {}, body: '' }, /^\/app does not lead to \/app\/ \(404\)/],
    ['a sign-in link that loses its code', '/app?x=1', leads('/app/'), /^\/app\?x=1 does not lead to \/app\/\?x=1/],
  ])('says so of %s', async (_what, address, answer, problem) => {
    expect(await foundOfApp({ ...rightApp(), [address]: answer })).toEqual([expect.stringMatching(problem)]);
  });

  // Until the website has the root everywhere, the app answers whether it was left its addresses or not.
  it('asks only once the website has the root, and does not wait for ever', async () => {
    const asked: string[] = [];
    let times = 0;
    const ask = (address: string) => {
      asked.push(address);
      return Promise.resolve(address === '/' && (times += 1) < 3 ? leads('/app/') : (rightApp()[address] ?? { status: 404, headers: {}, body: '' }));
    };
    expect(await appProblems({ nothing: NOTHING, ask, tries: 5, pause: 0 })).toEqual([]);
    expect(asked.slice(0, 3)).toEqual(['/', '/', '/']);
    expect(asked[3]).not.toBe('/');
    expect(await foundOfApp({ ...rightApp(), '/': leads('/app/') }, 2)).toEqual([]);
  });

  // Asked of the real Worker, as it answers at the app's addresses when nothing keeps them from it.
  it('knows the website when it answers for the app, at each address, and ends with a code of its own', async () => {
    const website = inject('website');
    const ask = async (address: string): Promise<Answer> => {
      const answer = await fetch(website + address, { redirect: 'manual' });
      return { status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() };
    };
    const said = await appProblems({ nothing: NOTHING, ask, tries: 1, pause: 0 });
    expect(said).toEqual(['The website answers for the app: /app/', 'The website answers for the app: /app/settings']);
    expect(codeOf(said)).toBe(3);
  });

  it('ends with another code when the app is not right for a reason of its own, and with none when it is', async () => {
    expect(codeOf(await foundOfApp({ ...rightApp(), '/app/': { status: 500, headers: {}, body: '' } }))).toBe(1);
    expect(codeOf([])).toBe(0);
  });
});
