import { renderHook } from '@testing-library/react-native';
import { BackHandler, Platform } from 'react-native';

import { useDismiss } from './useDismiss';

const platform = Platform.OS;
afterEach(() => {
  Platform.OS = platform;
  jest.restoreAllMocks();
  delete (globalThis as { document?: unknown }).document;
});

describe('the ways out that are no button (#143)', () => {
  it('Android’s Back puts the thing away and goes no further', async () => {
    const remove = jest.fn();
    const listen = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove } as never);
    const close = jest.fn();
    const { rerender } = await renderHook(({ open }: { open: boolean }) => useDismiss(open, close), { initialProps: { open: false } });
    expect(listen).not.toHaveBeenCalled();
    await rerender({ open: true });
    expect(listen.mock.calls[0]![0]).toBe('hardwareBackPress');
    expect((listen.mock.calls[0]![1] as () => boolean)()).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    await rerender({ open: false });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  // react-native-web's BackHandler writes an error to the console when it is so much as asked.
  it('Esc in a browser, and no other key', async () => {
    Platform.OS = 'web';
    const listen = jest.spyOn(BackHandler, 'addEventListener');
    const document = { addEventListener: jest.fn(), removeEventListener: jest.fn() };
    (globalThis as { document?: unknown }).document = document;
    const close = jest.fn();
    const { unmount } = await renderHook(() => useDismiss(true, close));
    const [name, onKey] = document.addEventListener.mock.calls[0]!;
    expect(name).toBe('keydown');
    onKey({ key: 'a' });
    expect(close).not.toHaveBeenCalled();
    onKey({ key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    await unmount();
    expect(document.removeEventListener).toHaveBeenCalledWith('keydown', onKey);
    expect(listen).not.toHaveBeenCalled();
  });
});
