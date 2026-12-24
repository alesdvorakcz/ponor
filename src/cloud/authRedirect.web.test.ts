import { setActiveLanguage } from '../i18n';
// The browser's file by its full name: Jest resolves `./authRedirect` to the phone's, as Metro does
// for a phone.
import { confirmationRedirect } from './authRedirect.web';

beforeAll(() => {
  process.env.EXPO_BASE_URL = '/app';
  Object.assign(globalThis, { window: { ...globalThis.window, location: { origin: 'https://ponor.app' } } });
});
afterAll(() => {
  delete process.env.EXPO_BASE_URL;
});

afterEach(() => setActiveLanguage('en'));

describe('where the mails’ links come back to in a browser (#26, #14)', () => {
  it('is the page’s own address, with the language beside it only when the app speaks Czech', () => {
    setActiveLanguage('en');
    expect(confirmationRedirect()).toBe('https://ponor.app/app/');
    setActiveLanguage('cs');
    expect(confirmationRedirect()).toBe('https://ponor.app/app/?lang=cs');
  });
});
