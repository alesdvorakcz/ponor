import { forgetReset, rememberReset, resetAskedFor } from './resetAsked';
import { sessionStore } from './sessionStore';

const mockKept = new Map<string, string>();
jest.mock('./sessionStore', () => ({
  sessionStore: {
    getItem: jest.fn(async (key: string) => mockKept.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => void mockKept.set(key, value)),
    removeItem: jest.fn(async (key: string) => void mockKept.delete(key)),
  },
}));
beforeEach(() => mockKept.clear());

describe('whose new password was asked for here (#176)', () => {
  it('is kept beside the session, until it is forgotten', async () => {
    expect(await resetAskedFor('jana@example.com')).toBe('nobody');
    await rememberReset('jana@example.com');
    expect(await resetAskedFor('jana@example.com')).toBe('this');
    await forgetReset();
    expect(await resetAskedFor('jana@example.com')).toBe('nobody');
  });

  // The auth server keeps an address in small letters, whatever was typed.
  it('is the same address however it was typed, and nobody else’s', async () => {
    await rememberReset('Jana@Example.com');
    expect(await resetAskedFor('jana@example.com')).toBe('this');
    expect(await resetAskedFor('petr@example.com')).toBe('another');
    expect(await resetAskedFor(undefined)).toBe('another');
  });

  // A keychain that will not answer costs the diver the form, never the sign-in.
  it('is nobody’s when the store refuses, and never throws', async () => {
    (sessionStore.getItem as jest.Mock).mockRejectedValueOnce(new Error('locked'));
    expect(await resetAskedFor('jana@example.com')).toBe('nobody');
    (sessionStore.setItem as jest.Mock).mockRejectedValueOnce(new Error('locked'));
    await expect(rememberReset('jana@example.com')).resolves.toBeUndefined();
    (sessionStore.removeItem as jest.Mock).mockRejectedValueOnce(new Error('locked'));
    await expect(forgetReset()).resolves.toBeUndefined();
  });
});
