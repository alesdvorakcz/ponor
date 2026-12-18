import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { KEYS_COMING_MS, PICKER_WINDOW_EDGE, PICKER_WINDOW_GAP, usePagePicker, usePagePickerHost, windowLeft, windowTop, type PagePickerHost } from './PagePicker';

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

describe('the one picker a page has up', () => {
  let host: PagePickerHost;
  function Page() {
    host = usePagePickerHost();
    return null;
  }
  const shown = (name: string) => ({ name, picker: <Text>{name}</Text>, row: null });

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
