import { setActiveLanguage } from '../i18n';
// The browser's file by its full name: Jest resolves `./authRedirect` to the phone's, as Metro does
// for a phone.
import { confirmationRedirect } from './authRedirect.web';

beforeAll(() => {
  Object.assign(globalThis, { window: { ...globalThis.window, location: { origin: 'https://ponor.app' } } });
});

afterEach(() => setActiveLanguage('en'));

describe('where the mails’ links come back to in a browser (#26, #14)', () => {
  it('is the page’s own address, with the language beside it only when the app speaks Czech', () => {
    setActiveLanguage('en');
    expect(confirmationRedirect()).toBe('https://ponor.app/');
    setActiveLanguage('cs');
    expect(confirmationRedirect()).toBe('https://ponor.app/?lang=cs');
  });
});
