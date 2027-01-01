// The browser's file by its full name: Jest resolves `./websitePage` to the phone's.
import { openWebsitePage, pageOfWebsite } from './websitePage.web';

const replace = jest.fn();
const location = { origin: 'https://ponor.app', search: '', replace };
/** What the form is opened with, as the website writes it (`website/app/appLinks.ts`). */
const openedFrom = (...pages: string[]) => {
  location.search = pages.length === 0 ? '' : `?${pages.map((page) => `from=${encodeURIComponent(page)}`).join('&')}`;
};

beforeAll(() => {
  Object.assign(globalThis, { window: { ...globalThis.window, location } });
});
beforeEach(() => {
  process.env.EXPO_BASE_URL = '/app';
  replace.mockReset();
});
afterAll(() => {
  delete process.env.EXPO_BASE_URL;
});

describe('the page of the website a sign-in goes back to (#181)', () => {
  it.each([
    ['/site/ss-thistlegorm-42d4ef96207f'],
    // Where the map was left stands behind the #.
    ['/map#8.35/27.6/34.05'],
    ['/search?q=blue%20hole'],
    // Decoded once more, each of these is another search.
    ['/search?q=Shark%20%26%20Yolanda'],
    ['/search?q=c%2B%2B'],
    ['/search?q=%231%20reef'],
    ['/search?q=100%25'],
    ['/'],
    // A page of the website that only begins with the same letters.
    ['/apple'],
  ])('is %s as it was asked for', (from) => {
    openedFrom(from);
    expect(pageOfWebsite()).toBe(from);
  });

  it.each([
    ['another address', 'https://x.test/'],
    ['another address without its beginning', '//x.test/site'],
    ['another address, as a browser reads a backslash', '/\\x.test'],
    ['another address, which a dot hides', '/.//x.test/site'],
    ['a script', 'javascript:alert(1)'],
    ['a name of another program', 'ponor://map'],
    ['an address that only says it is ours', 'blob:https://ponor.app/app/account'],
    ['our own address whole', 'https://ponor.app/map'],
    ['a path that does not begin at the top', 'map'],
    ['the app', '/app'],
    ['the app’s own form, which would come back for ever', '/app/account?from=/map'],
    ['the app by a way round', '/site/../app/account'],
    ['the app, its letters written as numbers', '/%61pp/account'],
    ['something that is no address', 'https://'],
    ['nothing', ''],
  ])('is not %s', (_what, from) => {
    openedFrom(from);
    expect(pageOfWebsite()).toBeNull();
  });

  it('is none when the form was opened in the app', () => {
    openedFrom();
    expect(pageOfWebsite()).toBeNull();
  });

  it('is none where the app stands at the root and there is no website', () => {
    delete process.env.EXPO_BASE_URL;
    openedFrom('/map');
    expect(pageOfWebsite()).toBeNull();
  });

  it('is opened in place of the form, so Back does not lead to it', () => {
    openWebsitePage('/map');
    expect(replace).toHaveBeenCalledWith('/map');
  });
});
