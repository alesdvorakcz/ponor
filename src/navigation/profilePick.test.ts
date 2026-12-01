import { router } from 'expo-router';

import type { ImportedDive } from '../domain/import/types';
import { forgetProfile, openAddProfile, pendingProfile, type PendingProfile } from './profilePick';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
}));

const mockPush = router.push as jest.Mock;

function pending(): PendingProfile {
  return {
    diveId: 'd1',
    source: 'file',
    label: 'Suunto D5',
    fileName: 'dive.fit',
    imported: { dive: {}, samples: [] } as unknown as ImportedDive,
    same: true,
  };
}

/** The token `openAddProfile` handed to the router — the only way the page ever learns it. */
function pushedToken(): string {
  return mockPush.mock.calls[mockPush.mock.calls.length - 1][0].params.token;
}

beforeEach(() => {
  mockPush.mockClear();
});

describe('handing a read file to the Add profile page', () => {
  it('pushes the page for the dive with a token, and the token finds the file', () => {
    const entry = pending();
    openAddProfile(entry);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/dive/[id]/profile',
      params: { id: 'd1', token: pushedToken() },
    });
    expect(pendingProfile(pushedToken())).toBe(entry);
  });

  it('gives each open its own token', () => {
    openAddProfile(pending());
    const first = pushedToken();
    openAddProfile(pending());
    expect(pushedToken()).not.toBe(first);
    expect(pendingProfile(first)).not.toBeNull();
  });

  it('forgets an entry once the page lets go of it', () => {
    openAddProfile(pending());
    const token = pushedToken();
    forgetProfile(token);
    expect(pendingProfile(token)).toBeNull();
  });

  it('answers null, without throwing, for a token it never saw (a reload lost it)', () => {
    expect(pendingProfile('never-issued')).toBeNull();
    expect(() => forgetProfile('never-issued')).not.toThrow();
  });
});
