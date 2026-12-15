import { setActiveLanguage } from '../i18n';
import { dismissSignInNotice, leaveSignInNotice, signInNotice, signInNoticeLines } from './signInNotice';

const JANA = { id: 'u0', email: 'jana@example.com' };

afterEach(() => {
  dismissSignInNotice();
  setActiveLanguage('en');
});

// #152: the account page closes once a sign-in works, and what it did is said on the Dives list.
describe('what a sign-in did', () => {
  it('is kept until it is put away', () => {
    leaveSignInNotice({ adopted: 2, replaced: JANA });
    expect(signInNotice()).toEqual({ adopted: 2, replaced: JANA });
    dismissSignInNotice();
    expect(signInNotice()).toBeNull();
  });

  it('says whose logbook went before what came in, as the account page did', () => {
    expect(signInNoticeLines({ adopted: 1, replaced: JANA })).toEqual([
      'The logbook of jana@example.com was removed from this phone. It stays in that account.',
      '1 dive from this phone was added to your logbook.',
    ]);
    expect(signInNoticeLines({ adopted: 0, replaced: { id: 'u0', email: null } })).toEqual([
      'The logbook of the account signed in before was removed from this phone. It stays in that account.',
    ]);
  });

  // A sign-in with nothing to say leaves nothing, and the last one's notice was about a sign-in this
  // one has followed.
  it('is nothing after a sign-in with nothing to say, which takes the last one away', () => {
    leaveSignInNotice({ adopted: 4, replaced: null });
    leaveSignInNotice({ adopted: 0, replaced: null });
    expect(signInNotice()).toBeNull();
  });

  it('is said in the language of the moment, not of the sign-in', () => {
    leaveSignInNotice({ adopted: 3, replaced: null });
    setActiveLanguage('cs');
    expect(signInNoticeLines(signInNotice()!)).toEqual(['Z tohoto telefonu byly do vašeho deníku přidány 3 ponory.']);
  });
});
