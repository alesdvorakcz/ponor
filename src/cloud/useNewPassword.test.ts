import { renderHook } from '@testing-library/react-native';

import { useNewPasswordOwed, type NewPasswordOwed } from '../platform/newPasswordOwed';
import { setAuthLinkState, type AuthLinkState } from './authLinkState';
import { useNewPassword } from './useNewPassword';

jest.mock('../platform/newPasswordOwed', () => ({ useNewPasswordOwed: jest.fn() }));

const RECOVERY: AuthLinkState = { kind: 'recovery', adopted: 0, replaced: null };
const IDLE: AuthLinkState = { kind: 'idle' };

async function step(link: AuthLinkState, owed: NewPasswordOwed, userId: string | null = 'jana') {
  (useNewPasswordOwed as jest.Mock).mockReturnValue(owed);
  setAuthLinkState(link);
  const { result, unmount } = await renderHook(() => useNewPassword(userId));
  const answer = result.current;
  await unmount();
  return answer;
}

afterEach(() => setAuthLinkState(IDLE));

describe('where a reset stands (#173)', () => {
  // A phone keeps nothing outside the app's memory, and its own link's word is all there is.
  it('is what this copy’s own link did, on a phone', async () => {
    expect(await step(RECOVERY, 'notKept')).toBe('ask');
    expect(await step({ kind: 'passwordChanged' }, 'notKept')).toBe('changed');
    expect(await step(IDLE, 'notKept')).toBe('none');
    expect(await step({ kind: 'signedIn', adopted: 1, replaced: null }, 'notKept')).toBe('none');
  });

  it('is still asked for after a reload, and in the browser’s other tab', async () => {
    expect(await step(IDLE, 'owed')).toBe('ask');
    expect(await step(RECOVERY, 'owed')).toBe('ask');
  });

  it('is no longer asked for here once another tab saved it', async () => {
    expect(await step(RECOVERY, 'saved')).toBe('changed');
    expect(await step({ kind: 'passwordChanged' }, 'saved')).toBe('changed');
    expect(await step(IDLE, 'saved')).toBe('none');
  });

  // The browser's record names the account and lasts an hour; what this tab's link once did does
  // neither. Found in review: the form came back under the next account to sign in, whose password it
  // would have changed.
  it('is never asked of an account the browser has no record for, whatever this tab’s link did', async () => {
    expect(await step(RECOVERY, 'none', 'petr')).toBe('none');
    expect(await step({ kind: 'passwordChanged' }, 'none', 'petr')).toBe('none');
  });

  it('is nobody’s while nobody is signed in', async () => {
    expect(await step(RECOVERY, 'owed', null)).toBe('none');
    expect(await step(RECOVERY, 'notKept', null)).toBe('none');
  });
});
