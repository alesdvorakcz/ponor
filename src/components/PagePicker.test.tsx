import { act, fireEvent, render } from '@testing-library/react-native';
import { Text, type ViewInstance } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { KEYS_COMING_MS, PICKER_WINDOW_EDGE, PICKER_WINDOW_GAP, PickerWindow, usePagePicker, usePagePickerHost, windowLeft, windowTop, type PagePickerHost } from './PagePicker';

import { makeStyles } from '../theme/styles';

// #155: where the floating window stands by its row, on a page whose room runs from 24 to 1,160.
describe('where a tablet’s window stands', () => {
  const room = { top: 24, bottom: 1160 };

  it('stands under the row, the gap away', () => {
    expect(windowTop({ top: 585, bottom: 633 }, 280, room)).toBe(633 + PICKER_WINDOW_GAP);
  });

  it('takes the last place that still fits under the row', () => {
    const bottom = room.bottom - PICKER_WINDOW_EDGE - 280 - PICKER_WINDOW_GAP;
    expect(windowTop({ top: bottom - 48, bottom }, 280, room)).toBe(bottom + PICKER_WINDOW_GAP);
    expect(windowTop({ top: bottom - 47, bottom: bottom + 1 }, 280, room)).toBe(bottom - 47 - PICKER_WINDOW_GAP - 280);
  });

  it('stands over the row where there is no room under it', () => {
    expect(windowTop({ top: 1005, bottom: 1053 }, 280, room)).toBe(1005 - PICKER_WINDOW_GAP - 280);
  });

  // A calendar in a low window, opened from a row in its middle.
  it('stays on the page where neither side has the room', () => {
    const low = { top: 24, bottom: 620 };
    expect(windowTop({ top: 300, bottom: 348 }, 420, low)).toBe(620 - PICKER_WINDOW_EDGE - 420);
    expect(windowTop({ top: 300, bottom: 348 }, 700, low)).toBe(24 + PICKER_WINDOW_EDGE);
  });

  it('ends where the row ends, and never starts off the page', () => {
    expect(windowLeft({ x: 134, width: 624 }, 320)).toBe(134 + 624 - 320);
    expect(windowLeft({ x: 8, width: 200 }, 320)).toBe(PICKER_WINDOW_EDGE);
  });
});

// Found in review (PR #207): the height alone was watched, and a window dragged wider on the iPad left the
// picker by the place its row had been.
it('looks for its row again when the page takes another size, its width alone included', async () => {
  const measureInWindow = jest.fn();
  const row = { measureInWindow } as unknown as ViewInstance;
  const styles = makeStyles('light');
  const t = await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 820, height: 1180 }, insets: { top: 24, left: 0, right: 0, bottom: 20 } }}>
      <PickerWindow shown={{ name: 'date', picker: <Text>calendar</Text>, spins: false, row }} scheme="light" onClose={() => {}} moved={0} />
    </SafeAreaProvider>,
  );
  const [layer] = t.container.queryAll((n) => n.props.onLayout !== undefined && [n.props.style].flat(5).includes(styles.pagePickerLayer));
  const sized = (width: number, height: number) => fireEvent(layer!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  await sized(820, 1180);
  const before = measureInWindow.mock.calls.length;
  await sized(640, 1180);
  expect(measureInWindow.mock.calls.length).toBe(before + 1);
});

// Found in the second round: the page's scrolling is not followed while the window is out of sight, so a
// time opened again a moment later stood by the place its row had been.
it('looks for its row again when it comes back into sight', async () => {
  const measureInWindow = jest.fn();
  const shown = { name: 'timeIn', picker: <Text>wheel</Text>, spins: true, row: { measureInWindow } as unknown as ViewInstance };
  const window = (resting: boolean) => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 820, height: 1180 }, insets: { top: 24, left: 0, right: 0, bottom: 20 } }}>
      <PickerWindow shown={shown} resting={resting} scheme="light" onClose={() => {}} moved={0} />
    </SafeAreaProvider>
  );
  const t = await render(window(true));
  const before = measureInWindow.mock.calls.length;
  await t.rerender(window(false));
  expect(measureInWindow.mock.calls.length).toBe(before + 1);
});

describe('the one picker a page has up', () => {
  let host: PagePickerHost;
  function Page() {
    host = usePagePickerHost();
    return null;
  }
  const shown = (name: string) => ({ name, picker: <Text>{name}</Text>, spins: false, row: null });

  it('is the last one opened, and what its field shows', async () => {
    await render(<Page />);
    expect(host.api.at).toBeNull();
    await act(() => host.api.open('date'));
    expect(host.shown).toBeNull();
    await act(() => host.api.show(shown('date')));
    expect(host.shown?.name).toBe('date');
    // The last picker stays until the next one's field has handed its own over, so the bar never
    // stands over nothing.
    await act(() => host.api.open('timeIn'));
    expect(host.api.at).toBe('timeIn');
    expect(host.shown?.name).toBe('date');
    await act(() => host.api.show(shown('timeIn')));
    expect(host.shown?.name).toBe('timeIn');
  });

  it('takes nothing from a field that is no longer open', async () => {
    await render(<Page />);
    await act(() => host.api.open('timeIn'));
    await act(() => host.api.show(shown('date')));
    expect(host.shown).toBeNull();
  });

  it('closes whichever is up, or only the one named', async () => {
    await render(<Page />);
    await act(() => host.api.open('date'));
    await act(() => host.api.show(shown('date')));
    await act(() => host.api.close('timeIn'));
    expect(host.api.at).toBe('date');
    await act(() => host.api.close('date'));
    expect(host.api.at).toBeNull();
    expect(host.shown).toBeNull();
    await act(() => host.api.open('timeIn'));
    await act(() => host.api.close());
    expect(host.api.at).toBeNull();
  });

  it('gives the keyboard a moment before it goes, and never takes another field’s with it', async () => {
    jest.useFakeTimers();
    try {
      await render(<Page />);
      await act(() => host.api.open('date'));
      await act(() => host.leave('date'));
      await act(() => jest.advanceTimersByTime(KEYS_COMING_MS - 1));
      expect(host.api.at).toBe('date');
      // Another field entered on the way does not put it off.
      await act(() => host.leave('date'));
      await act(() => jest.advanceTimersByTime(1));
      expect(host.api.at).toBeNull();

      await act(() => host.api.open('date'));
      await act(() => host.leave('date'));
      await act(() => host.api.open('timeIn'));
      await act(() => jest.advanceTimersByTime(KEYS_COMING_MS));
      expect(host.api.at).toBe('timeIn');

      // Opened again before it had gone, it stays.
      await act(() => host.leave('timeIn'));
      await act(() => host.api.open('timeIn'));
      await act(() => jest.advanceTimersByTime(KEYS_COMING_MS));
      expect(host.api.at).toBe('timeIn');
    } finally {
      jest.useRealTimers();
    }
  });

  it('has to be a page’s', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    function Lone() {
      usePagePicker();
      return null;
    }
    await expect(render(<Lone />)).rejects.toThrow('FormPage');
    quiet.mockRestore();
  });
});
