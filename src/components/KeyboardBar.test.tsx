import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { KeyboardBar } from './KeyboardBar';
import { type FormFieldProps } from './FormField';
import { FocusChainProvider } from './FocusChain';
import { WalkField } from './WalkField';

const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
afterEach(() => dismiss.mockClear());

const button = (t: RenderResult, label: string) =>
  t.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0];
const field = (name: string, props: Partial<FormFieldProps> = {}) => (
  <WalkField key={name} name={name} label={name} value="" onChange={() => {}} scheme="light" {...props} />
);
const page = (names: string[], shown = true) => (
  <FocusChainProvider order={['first', 'second', 'third']}>
    {names.map((name) => field(name))}
    <KeyboardBar shown={shown} scheme="light" />
  </FocusChainProvider>
);
/** Puts the diver in a field, as a press on it does. */
async function enter(t: RenderResult, name: string) {
  const input = t.container.queryAll((n) => n.type === 'TextInput' && n.props.accessibilityLabel === name)[0];
  if (!input) throw new Error(`no field ${name}`);
  await fireEvent(input, 'focus');
}

it('puts the keyboard away with Done', async () => {
  const t = await render(page(['first', 'second']));
  const done = button(t, 'Done');
  if (!done) throw new Error('no Done');
  await fireEvent.press(done);
  expect(dismiss).toHaveBeenCalledTimes(1);
});

it('walks both ways, and an arrow with nowhere to go takes no press', async () => {
  const t = await render(page(['first', 'second']));
  await enter(t, 'first');
  expect(button(t, 'Previous field')?.props.accessibilityState).toMatchObject({ disabled: true });
  expect(button(t, 'Next field')?.props.accessibilityState).toMatchObject({ disabled: false });
  await enter(t, 'second');
  expect(button(t, 'Previous field')?.props.accessibilityState).toMatchObject({ disabled: false });
  expect(button(t, 'Next field')?.props.accessibilityState).toMatchObject({ disabled: true });
});

it('offers no arrows on a page with one text field', async () => {
  const t = await render(page(['first']));
  expect(button(t, 'Previous field')).toBeUndefined();
  expect(button(t, 'Next field')).toBeUndefined();
  expect(button(t, 'Done')).toBeDefined();
});

it('is there only while the keyboard is', async () => {
  const t = await render(page(['first', 'second'], false));
  expect(button(t, 'Done')).toBeUndefined();
});

// Android's own navigation bar closes the keyboard, and a browser shows none.
it('is the iPhone’s alone', async () => {
  const os = Platform.OS;
  for (const other of ['android', 'web'] as const) {
    Platform.OS = other;
    const t = await render(page(['first', 'second']));
    expect(button(t, 'Done')).toBeUndefined();
    await act(() => cleanup());
  }
  Platform.OS = os;
});
