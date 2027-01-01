// The browser's file by its full name: Jest resolves `./websitePage` to the phone's.
import { openWebsitePage, pageOfWebsite } from './websitePage.web';

const replace = jest.fn();

beforeAll(() => {
  Object.assign(globalThis, { window: { ...globalThis.window, location: { origin: 'https://ponor.app', replace } } });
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
    ['/'],
    // A page of the website that only begins with the same letters.
    ['/apple'],
  ])('is %s as it was asked for', (from) => {
    expect(pageOfWebsite(from)).toBe(from);
  });

  it.each([
    ['another address', 'https://x.test/'],
    ['another address without its beginning', '//x.test/site'],
    ['another address, as a browser reads a backslash', '/\\x.test'],
    ['another address, which a dot hides', '/.//x.test/site'],
    ['a script', 'javascript:alert(1)'],
    ['a name of another program', 'ponor://map'],
    ['the app', '/app'],
    ['the app’s own form, which would come back for ever', '/app/account?from=/map'],
    ['the app by a way round', '/site/../app/account'],
    ['the app, its letters written as numbers', '/%61pp/account'],
    ['something that is no address', 'https://'],
    ['nothing', ''],
    ['nothing at all', undefined],
    ['two of them', ['/map', '/about']],
  ])('is not %s', (_what, from) => {
    expect(pageOfWebsite(from)).toBeNull();
  });

  it('is none where the app stands at the root and there is no website', () => {
    delete process.env.EXPO_BASE_URL;
    expect(pageOfWebsite('/map')).toBeNull();
  });

  it('is opened in place of the form, so Back does not lead to it', () => {
    openWebsitePage('/map');
    expect(replace).toHaveBeenCalledWith('/map');
  });
});
