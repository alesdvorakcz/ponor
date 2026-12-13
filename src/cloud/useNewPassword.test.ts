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
  // A phone keeps nothing outside the app's memory, so `owed` is always `none` there.
  it('is what this copy’s own link did, on a phone', async () => {
    expect(await step(RECOVERY, 'none')).toBe('ask');
    expect(await step({ kind: 'passwordChanged' }, 'none')).toBe('changed');
    expect(await step(IDLE, 'none')).toBe('none');
    expect(await step({ kind: 'signedIn', adopted: 1, replaced: null }, 'none')).toBe('none');
  });

  it('is still asked for after a reload, and in the browser’s other tab', async () => {
    expect(await step(IDLE, 'owed')).toBe('ask');
  });

  it('is no longer asked for here once another tab saved it', async () => {
    expect(await step(RECOVERY, 'saved')).toBe('changed');
    expect(await step(IDLE, 'saved')).toBe('none');
  });

  it('is nobody’s while nobody is signed in', async () => {
    expect(await step(RECOVERY, 'owed', null)).toBe('none');
  });
});
