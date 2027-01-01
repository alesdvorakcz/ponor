import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform, Pressable, Text, TextInput, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { makeStyles } from '../theme/styles';
import { DateTimeField } from './DateTimeField';
import { FormField } from './FormField';
import { FormPage } from './FormPage';
import { InfoSheetProvider } from './InfoSheet';
import { KEYS_COMING_MS, WHEEL_RESTS_MS } from './PagePicker';
import { WalkField } from './WalkField';

jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
const keyboard = useKeyboardShown as jest.Mock;
const PHONE = { width: 402, height: 874, scale: 3, fontScale: 1 };
const TABLET = { width: 820, height: 1180, scale: 2, fontScale: 1 };
const onWindow = (size: typeof PHONE) => (useWindowDimensions as jest.Mock).mockReturnValue(size);
beforeEach(() => onWindow(PHONE));
afterEach(() => {
  keyboard.mockReturnValue(false);
  jest.restoreAllMocks();
});

const styles = makeStyles('light');
const at = async (shown: boolean, bottom = 34, children = <Text>last field</Text>) => {
  keyboard.mockReturnValue(shown);
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}>
      <FormPage
        scheme="light"
        top={<Text>way out</Text>}
        notice={<Text>it failed</Text>}
        footer={<Text>save</Text>}
        scrollStyle={styles.formScroll}
        contentStyle={styles.formScrollContent}
      >
        {children}
      </FormPage>
    </SafeAreaProvider>,
  );
};
const scroll = (t: RenderResult) => {
  const [found] = t.container.queryAll((n) => n.props.contentContainerStyle !== undefined);
  if (!found) throw new Error('no scroll');
  return found;
};
const wordsIn = (n: ReturnType<typeof scroll>) => n.queryAll((k) => k.type === 'Text').map((k) => k.children.join(''));
const footer = (t: RenderResult) => {
  const [found] = t.container.queryAll((n) => [n.props.style].flat(5).includes(styles.formFooter));
  if (!found) throw new Error('no footer');
  return found;
};

// The rule #154 settled: Save stands at the bottom of the screen, and is the page's last thing while
// the keyboard is up, so the form has the room over the keys.
it('stands the footer under the scroll while the keyboard is away', async () => {
  const t = await at(false);
  expect(wordsIn(scroll(t))).toEqual(['last field']);
  expect(wordsIn(footer(t))).toEqual(['save']);
});

it('puts the notice and the footer at the end of the page while the keyboard is up', async () => {
  const t = await at(true);
  expect(wordsIn(scroll(t))).toEqual(['last field', 'it failed', 'save']);
  expect([footer(t).props.style].flat(5)).toContain(styles.formFooterInPage);
});

// The pinned footer clears the home indicator; on the page the page's own end does.
it('spends the device’s inset only on the pinned footer', async () => {
  const padding = (t: RenderResult) =>
    ([footer(t).props.style].flat(5).filter(Boolean) as { paddingBottom?: number }[]).reduce<number | undefined>((was, s) => s.paddingBottom ?? was, undefined);
  expect(padding(await at(false, 34))).toBe(58);
  expect(padding(await at(false, 0))).toBe(24);
  expect(padding(await at(true, 34))).toBe(0);
});

it('closes the keyboard on a drag, and leaves it up for a press on a control', async () => {
  const t = await at(false);
  expect(scroll(t).props.keyboardDismissMode).toBe('on-drag');
  expect(scroll(t).props.keyboardShouldPersistTaps).toBe('handled');
});

// `react-native-web` answers `on-drag` on every scroll, the browser's own to a focused field included,
// and takes the focus out of it.
it('asks for no drag in a browser', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  expect(scroll(await at(false)).props.keyboardDismissMode).toBe('none');
});

// On a small iPhone five names run under the bar. The drag that reaches the last of them used to close
// the keyboard, the field lost its focus, and the list went with it.
it('lets a drag scroll an open list of suggestions, and closes the keyboard again once it is gone', async () => {
  const names = (label: string, suggestions: { value: string; id: null }[]) => (
    <FormField label={label} value="" onChange={() => {}} scheme="light" suggestions={suggestions} />
  );
  const t = await at(
    true,
    34,
    <>
      {names('Buddy', [{ value: 'Petr', id: null }])}
      {names('Guide', [{ value: 'Ana', id: null }])}
      {names('Title', [])}
    </>,
  );
  const mode = () => scroll(t).props.keyboardDismissMode;
  expect(mode()).toBe('on-drag');
  await fireEvent(t.getByLabelText('Buddy'), 'focus');
  expect(mode()).toBe('none');
  // The old field's blur can come after the new one's focus.
  await fireEvent(t.getByLabelText('Guide'), 'focus');
  await fireEvent(t.getByLabelText('Buddy'), 'blur');
  expect(mode()).toBe('none');
  await fireEvent(t.getByLabelText('Guide'), 'blur');
  await fireEvent(t.getByLabelText('Title'), 'focus');
  expect(mode()).toBe('on-drag');
});

/**
 * **A page with a text field is a `FormPage`** (#154). The last rule about the keyboard was written
 * screen by screen, and the gear and certification pages never got it: their Save sat behind the keys
 * for a month. This reads the source, because such a page draws perfectly well until someone types.
 */
it('is the page of every screen with a text field', () => {
  const root = join(__dirname, '..');
  const sources = ['screens', 'components'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
      .map((file) => ({ file, text: readFileSync(join(root, dir, file), 'utf8') })),
  );
  const draws = (name: string) => sources.filter(({ text }) => new RegExp(`<${name}\\b`).test(text)).map(({ file }) => file);

  // The fields themselves, and the dive form's rows, which stand on its page.
  const PARTS = ['DiveFormGasFields.tsx', 'DiveFormOnThisDive.tsx', 'DiveFormTextField.tsx', 'WalkField.tsx'];
  const withFields = [...new Set([...draws('FormField'), ...draws('WalkField'), ...draws('ControlledTextField')])].filter((file) => !PARTS.includes(file));
  expect(withFields.length).toBeGreaterThan(6);
  const pages = draws('FormPage');
  expect(withFields.filter((file) => !pages.includes(file))).toEqual([]);

  // The footer ends the page while the keyboard is up, and leaves the clearance under it to the page
  // (`formFooterInPage`), so a page with a footer has some.
  const contents = sources
    .filter(({ file, text }) => pages.includes(file) && /\bfooter=/.test(text))
    .map(({ file, text }) => [file, /contentStyle=\{styles\.(\w+)\}/.exec(text)?.[1]] as const);
  expect(contents.length).toBeGreaterThan(5);
  const bottom = (name: string | undefined) => (styles[name as keyof typeof styles] as { paddingBottom?: number } | undefined)?.paddingBottom ?? 0;
  expect(contents.filter(([, name]) => bottom(name) < 20)).toEqual([]);

  // The search pages lift a field of their own; nothing else answers the keyboard by itself.
  const SEARCHES = ['AddedPlacesScreen.tsx', 'DiveCentersScreen.tsx', 'DiveSitesScreen.tsx', 'PlacePickerScreen.tsx', 'SearchScreen.tsx'];
  expect(draws('KeyboardAvoidingView').filter((file) => !SEARCHES.includes(file))).toEqual(['FormPage.tsx']);
});

/** A date's or a time's picker stands where the keys do, and goes when the diver turns elsewhere (#155). */
describe('with a date and a time on the page', () => {
  const pressed = jest.fn();
  function Form() {
    const [date, setDate] = useState('2026-11-30');
    const [time, setTime] = useState('14:00');
    const dates = { scheme: 'light', placeholder: 'Not set' } as const;
    return (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } }}>
        <FormPage
          scheme="light"
          top={<Text>way out</Text>}
          footer={<Text>save</Text>}
          walk={{ order: ['date', 'title', 'timeIn', 'buddy'] }}
          scrollStyle={styles.formScroll}
          contentStyle={styles.formScrollContent}
        >
          <DateTimeField name="date" label="Date" mode="date" value={date} onChange={setDate} {...dates} />
          <WalkField name="title" label="Title" value="" onChange={() => {}} scheme="light" />
          <DateTimeField name="timeIn" label="Time in" mode="time" value={time} onChange={setTime} onClear={setTime} info="timeIn" {...dates} />
          <WalkField name="buddy" label="Buddy" value="" onChange={() => {}} scheme="light" />
          <Pressable onPress={pressed} accessibilityRole="button" accessibilityLabel="Night" />
        </FormPage>
      </SafeAreaProvider>
    );
  }
  const form = () => render(<Form />, { wrapper: ({ children }) => <InfoSheetProvider scheme="light">{children}</InfoSheetProvider> });
  type Drawn = RenderResult['container'];
  const unseen = (n: Drawn | null): boolean => n !== null && (n.props.pointerEvents === 'none' || unseen(n.parent));
  const wheels = (t: RenderResult) => t.container.queryAll((n) => n.type === 'RNDateTimePicker');
  /** The pickers the diver can see. One put away may still be drawn (below). */
  const pickers = (t: RenderResult) => wheels(t).filter((n) => !unseen(n));
  const button = (t: RenderResult, label: string) => {
    const all = t.container.queryAll((n) => n.props.accessibilityRole === 'button' && String(n.props.accessibilityLabel).startsWith(label));
    // A window put away has its bar yet; the one the diver can press comes first.
    const found = all.find((n) => !unseen(n)) ?? all[0];
    if (!found) throw new Error(`no ${label}`);
    return found;
  };
  const styled = (t: RenderResult, style: unknown) => t.container.queryAll((n) => [n.props.style].flat(5).includes(style))[0];
  /** A finger on the page: down, and up again `by` points lower. */
  const finger = async (t: RenderResult, by = 0) => {
    const body = styled(t, styles.formPageBody);
    if (!body) throw new Error('no page');
    await fireEvent(body, 'touchStart', { nativeEvent: { pageX: 200, pageY: 400 } });
    return () => fireEvent(body, 'touchEnd', { nativeEvent: { pageX: 200, pageY: 400 + by } });
  };

  beforeEach(() => pressed.mockClear());

  it('stands the picker at the foot of a phone’s page, under the bar, with the footer ending the page', async () => {
    const t = await form();
    expect(wordsIn(scroll(t))).not.toContain('save');
    await fireEvent.press(button(t, 'Time in:'));
    const panel = styled(t, styles.pagePickerPanel);
    expect(panel?.queryAll((n) => n.type === 'RNDateTimePicker')).toHaveLength(1);
    expect(scroll(t).queryAll((n) => n.type === 'RNDateTimePicker')).toHaveLength(0);
    expect(wordsIn(scroll(t))).toContain('save');
    expect(button(t, 'Next field').props.accessibilityState).toMatchObject({ disabled: false });

    await fireEvent.press(button(t, 'Done'));
    expect(pickers(t)).toHaveLength(0);
    expect(wordsIn(scroll(t))).not.toContain('save');
  });

  it('floats it over a tablet’s page, with the same bar and the footer where it was', async () => {
    onWindow(TABLET);
    const t = await form();
    await fireEvent.press(button(t, 'Time in:'));
    const window = styled(t, styles.pagePickerWindow);
    expect(window?.queryAll((n) => n.type === 'RNDateTimePicker')).toHaveLength(1);
    expect(window?.queryAll((n) => n.props.accessibilityLabel === 'Next field')).not.toHaveLength(0);
    expect(wordsIn(scroll(t))).not.toContain('save');
    expect(styled(t, styles.pagePickerPanel)).toBeUndefined();

    await fireEvent.press(button(t, 'Done'));
    expect(pickers(t)).toHaveLength(0);
    expect(unseen(button(t, 'Close'))).toBe(true);
    // A touch beside the window, whatever is under it.
    await fireEvent.press(button(t, 'Time in:'));
    await fireEvent.press(button(t, 'Close'));
    expect(pickers(t)).toHaveLength(0);
  });

  it('has one picker up at a time, each its own', async () => {
    const t = await form();
    await fireEvent.press(button(t, 'Time in:'));
    const up = await finger(t);
    await fireEvent.press(button(t, 'Date:'));
    await up();
    await act(() => new Promise((done) => setTimeout(done, KEYS_COMING_MS + 20)));
    expect(pickers(t).map((n) => n.props.mode)).toEqual(['date']);
    expect(button(t, 'Time in:').props.accessibilityState).toMatchObject({ expanded: false });
  });

  it('closes it for a press elsewhere on the page, and not for a drag', async () => {
    const t = await form();
    await fireEvent.press(button(t, 'Time in:'));
    await (await finger(t, 60))();
    await act(() => new Promise((done) => setTimeout(done, KEYS_COMING_MS + 20)));
    expect(pickers(t)).toHaveLength(1);
    const up = await finger(t, 3);
    await fireEvent.press(button(t, 'Night'));
    await up();
    expect(pressed).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(pickers(t)).toHaveLength(0));
  });

  it('leaves the open row to answer for itself: its ⓘ leaves the picker up', async () => {
    const t = await form();
    await fireEvent.press(button(t, 'Time in:'));
    const card = styled(t, styles.formFieldCardFocused);
    const stopPropagation = jest.fn();
    await fireEvent(card!, 'touchEnd', { stopPropagation });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    await fireEvent.press(button(t, 'About Time in'));
    expect(pickers(t)).toHaveLength(1);
    // And a row at rest keeps nothing from the page.
    await fireEvent.press(button(t, 'Done'));
    expect(styled(t, styles.formFieldCard)?.props.onTouchEnd).toBeUndefined();
  });

  it('walks from a picker to a text field, and from a text field to a picker', async () => {
    const { focus } = (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype;
    const t = await form();
    await fireEvent.press(button(t, 'Date:'));
    expect(button(t, 'Previous field').props.accessibilityState).toMatchObject({ disabled: true });
    focus.mockClear();
    await fireEvent.press(button(t, 'Next field'));
    expect((focus.mock.contexts[0] as { props: object }).props).toMatchObject({ accessibilityLabel: 'Title' });

    keyboard.mockReturnValue(true);
    await t.rerender(<Form />);
    await fireEvent(t.getByLabelText('Title'), 'focus');
    await fireEvent.press(button(t, 'Next field'));
    expect(button(t, 'Time in:').props.accessibilityState).toMatchObject({ expanded: true });
    // It waits for the keys to go, and then stands where they stood.
    expect(pickers(t)).toHaveLength(0);
    keyboard.mockReturnValue(false);
    await t.rerender(<Form />);
    expect(pickers(t).map((n) => n.props.mode)).toEqual(['time']);
  });

  // Found in review (PR #207) and seen on the simulator: iOS says where a wheel stands only once it has
  // stopped, so Done right after a flick left the row on the old time.
  describe('a wheel put away while it still turns', () => {
    const turnTo = (wheel: Drawn | undefined, hour: number) =>
      fireEvent(wheel!, 'change', { nativeEvent: { timestamp: new Date(2026, 10, 30, hour, 5).getTime(), utcOffset: 0 } });
    const time = (t: RenderResult) => String(button(t, 'Time in:').props.accessibilityLabel);

    it.each([
      ['phone', PHONE],
      ['tablet', TABLET],
    ])('still sets the time it stops on, the same control all the way (%s)', async (_name, size) => {
      onWindow(size);
      const t = await form();
      await fireEvent.press(button(t, 'Time in:'));
      const [wheel] = wheels(t);
      await fireEvent.press(button(t, 'Done'));
      expect(pickers(t)).toHaveLength(0);
      expect(wheels(t)[0]).toBe(wheel);
      // Every view of ours round it has a native one of its own, or the wheel changes parents as it is put
      // away and iOS stops it without saying where (`WHEEL_RESTS_MS`).
      let n = wheel!.parent;
      for (; n !== null && n.props.pointerEvents !== 'none'; n = n.parent) expect(n.props.collapsable).toBe(false);
      expect(n?.props.collapsable).toBe(false);
      // Nor is it laid out again: on a phone it stays the whole panel.
      if (size === PHONE) expect([n?.props.style].flat(5)).toContain(styles.pagePickerPanel);
      await turnTo(wheel, 9);
      expect(time(t)).toBe('Time in: 09:05');
    });

    // Found in the second round: another date opened meanwhile took the wheel off.
    it.each([
      ['phone, after Done', PHONE, true],
      ['phone, straight from the wheel', PHONE, false],
      ['tablet, after Done', TABLET, true],
      ['tablet, straight from the wheel', TABLET, false],
    ])('still sets its time with another picker up (%s)', async (_name, size, done) => {
      onWindow(size);
      const t = await form();
      await fireEvent.press(button(t, 'Time in:'));
      const [wheel] = wheels(t);
      if (done) await fireEvent.press(button(t, 'Done'));
      await fireEvent.press(button(t, 'Date:'));
      expect(pickers(t).map((n) => n.props.mode)).toEqual(['date']);
      expect(wheels(t).some((n) => n === wheel)).toBe(true);
      await turnTo(wheel, 9);
      expect(time(t)).toBe('Time in: 09:05');
      // Nor does the calendar's going take it off, and pressed for again it is the same wheel.
      await fireEvent.press(button(t, 'Done'));
      expect(wheels(t)).toHaveLength(1);
      expect(wheels(t)[0]).toBe(wheel);
      await fireEvent.press(button(t, 'Time in:'));
      expect(pickers(t)).toHaveLength(1);
      expect(pickers(t)[0]).toBe(wheel);
    });

    it('is the same control when the keyboard takes its place', async () => {
      const t = await form();
      await fireEvent.press(button(t, 'Time in:'));
      const [wheel] = wheels(t);
      keyboard.mockReturnValue(true);
      await t.rerender(<Form />);
      expect(pickers(t)).toHaveLength(0);
      expect(wheels(t)[0]).toBe(wheel);
    });

    it('does not fill a time the × has emptied', async () => {
      const t = await form();
      await fireEvent.press(button(t, 'Time in:'));
      await fireEvent.press(button(t, 'Clear Time in'));
      expect(wheels(t)).toHaveLength(0);
    });

    it('goes once it has had the time to stop, and a calendar goes at once', async () => {
      jest.useFakeTimers();
      try {
        const t = await form();
        await fireEvent.press(button(t, 'Time in:'));
        await fireEvent.press(button(t, 'Done'));
        await act(() => jest.advanceTimersByTime(WHEEL_RESTS_MS - 1));
        expect(wheels(t)).toHaveLength(1);
        await act(() => jest.advanceTimersByTime(1));
        expect(wheels(t)).toHaveLength(0);
        await fireEvent.press(button(t, 'Date:'));
        await fireEvent.press(button(t, 'Done'));
        expect(wheels(t)).toHaveLength(0);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  // The owner, 2026-12-18: an arrow through an empty time must not log the hour the dive was written up.
  describe('an empty time the arrows lead to', () => {
    const emptyTime = async () => {
      const t = await form();
      await fireEvent.press(button(t, 'Clear Time in'));
      await fireEvent(t.getByLabelText('Title'), 'focus');
      keyboard.mockReturnValue(true);
      await t.rerender(<Form />);
      await fireEvent.press(button(t, 'Next field'));
      keyboard.mockReturnValue(false);
      await t.rerender(<Form />);
      return t;
    };
    const time = (t: RenderResult) => String(button(t, 'Time in:').props.accessibilityLabel);

    it('shows the time as it opens, and is empty again when an arrow leads on', async () => {
      const t = await emptyTime();
      expect(time(t)).toMatch(/^Time in: \d\d:\d\d$/);
      await fireEvent.press(button(t, 'Next field'));
      expect(time(t)).toBe('Time in: Not set');
    });

    it('keeps it after Done, a press elsewhere, or a turn of the wheel', async () => {
      const done = await emptyTime();
      await fireEvent.press(button(done, 'Done'));
      expect(time(done)).toMatch(/\d\d:\d\d$/);
      await act(() => cleanup());

      const elsewhere = await emptyTime();
      await fireEvent(elsewhere.getByLabelText('Buddy'), 'focus');
      expect(time(elsewhere)).toMatch(/\d\d:\d\d$/);
      await act(() => cleanup());

      const turned = await emptyTime();
      const moment = new Date(2026, 10, 30, 9, 5).getTime();
      await fireEvent(pickers(turned)[0]!, 'change', { nativeEvent: { timestamp: moment, utcOffset: 0 } });
      await fireEvent.press(button(turned, 'Next field'));
      expect(time(turned)).toBe('Time in: 09:05');
    });

    // A tap on the day already picked sends no value, and a wheel sends its own only once it has stopped
    // (found in review, PR #207).
    it('keeps it once the picker has been touched, whether or not it sent a value', async () => {
      const t = await emptyTime();
      await fireEvent(pickers(t)[0]!, 'touchStart', { nativeEvent: {} });
      await fireEvent.press(button(t, 'Next field'));
      expect(time(t)).toMatch(/\d\d:\d\d$/);
    });

    it('keeps a time the diver pressed for, and one the dive had', async () => {
      const t = await form();
      await fireEvent.press(button(t, 'Time in:'));
      await fireEvent.press(button(t, 'Next field'));
      expect(time(t)).toBe('Time in: 14:00');
      await fireEvent.press(button(t, 'Clear Time in'));
      await fireEvent.press(button(t, 'Time in:'));
      await fireEvent.press(button(t, 'Next field'));
      expect(time(t)).toMatch(/\d\d:\d\d$/);
    });
  });

  // With a hardware keyboard no keys come up, so nothing but the field itself says the diver is in it.
  it('is gone once the diver is in a text field, whether or not keys come up', async () => {
    const t = await form();
    await fireEvent.press(button(t, 'Time in:'));
    await fireEvent(t.getByLabelText('Buddy'), 'focus');
    await waitFor(() => expect(pickers(t)).toHaveLength(0));
  });

  it('gives its place to the keyboard and does not come back after it', async () => {
    const t = await form();
    await fireEvent.press(button(t, 'Time in:'));
    keyboard.mockReturnValue(true);
    await t.rerender(<Form />);
    expect(pickers(t)).toHaveLength(0);
    expect(button(t, 'Done')).toBeDefined();
    keyboard.mockReturnValue(false);
    await t.rerender(<Form />);
    expect(pickers(t)).toHaveLength(0);
  });
});
