import { setActiveLanguage } from '../i18n';
import { confirmationRedirect } from './authRedirect';

/**
 * **The mails' language travels in the address their links come back to** (#14). The auth server
 * picks a mail's words by comparing this address, whole, with the Czech ones written in the
 * templates (`supabase/mail/`), so what is pinned here is the address character for character. The
 * browser's is in `authRedirect.web.test.ts`.
 */
afterEach(() => setActiveLanguage('en'));

describe('where the mails’ links come back to on a phone', () => {
  it('is the address it has always been when the app speaks English', () => {
    setActiveLanguage('en');
    expect(confirmationRedirect()).toBe('ponor://');
  });

  it('says so when the app speaks Czech', () => {
    setActiveLanguage('cs');
    expect(confirmationRedirect()).toBe('ponor://?lang=cs');
  });

  it('is asked for at the moment of sending, so a language changed in Settings counts', () => {
    setActiveLanguage('cs');
    confirmationRedirect();
    setActiveLanguage('en');
    expect(confirmationRedirect()).toBe('ponor://');
  });
});
