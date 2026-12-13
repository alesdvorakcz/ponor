import { setActiveLanguage } from '../i18n';
import { confirmationRedirect as onThePhone } from './authRedirect';
// The browser's file by its full name: Jest resolves `./authRedirect` to the phone's, as Metro does
// for a phone.
import { confirmationRedirect as inTheBrowser } from './authRedirect.web';

/**
 * **The mails' language travels in the address their links come back to** (#14). The auth server
 * picks a mail's words by comparing this address, whole, with the Czech ones written in the
 * templates (`supabase/mail/`), so what is pinned here is the address character for character.
 */
beforeAll(() => {
  Object.assign(globalThis, { window: { ...globalThis.window, location: { origin: 'https://ponor.app' } } });
});

afterEach(() => setActiveLanguage('en'));

describe('where the mails’ links come back to', () => {
  it('is the address it has always been when the app speaks English', () => {
    setActiveLanguage('en');
    expect(onThePhone()).toBe('ponor://');
    expect(inTheBrowser()).toBe('https://ponor.app/');
  });

  it('says so when the app speaks Czech', () => {
    setActiveLanguage('cs');
    expect(onThePhone()).toBe('ponor://?lang=cs');
    expect(inTheBrowser()).toBe('https://ponor.app/?lang=cs');
  });

  it('is asked for at the moment of sending, so a language changed in Settings counts', () => {
    setActiveLanguage('cs');
    onThePhone();
    setActiveLanguage('en');
    expect(onThePhone()).toBe('ponor://');
  });
});
