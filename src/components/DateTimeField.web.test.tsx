import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { makeStyles } from '../theme/styles';
import { DateTimeField } from './DateTimeField.web';

/**
 * The browser's date field (#26), for #144's value in words: a date input cannot show words, so while
 * the field says *Doesn't expire* the words stand where the input is, with the field's ×; a date is
 * typed after ×. And for #140's empty value: *Not set* over an unseen input until the diver is in it.
 */
const noop = () => {};

function inputOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'input')[0] : undefined;
}

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function clearOf(t: RenderResult, label: string) {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).find(
    (n) => String(n.props?.accessibilityLabel ?? '') === `Clear ${label}`,
  );
}

it('shows the words in place of the date input, and a × that hands back the empty string', async () => {
  const onClear = jest.fn();
  const t = await render(
    <DateTimeField name="field" label="Expires" value={null} onChange={noop} onClear={onClear} mode="date" scheme="dark" stated="Doesn’t expire" />,
  );

  expect(inputOf(t)).toBeUndefined();
  const words = (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).find((n) => n.children[0] === 'Doesn’t expire');
  expect(words?.props?.style).toBe(makeStyles('dark').formFieldPickerWords);

  fireEvent.press(clearOf(t, 'Expires') as never);
  expect(onClear).toHaveBeenCalledWith('');
});

it('keeps the date input when there are no words to say', async () => {
  const t = await render(<DateTimeField name="field" label="Expires" value={null} onChange={noop} onClear={noop} mode="date" scheme="dark" />);

  expect(inputOf(t)?.props.type).toBe('date');
  expect(textIn(t)).not.toContain('Doesn’t expire');
});

it('keeps the date input, holding its date, when the field holds one', async () => {
  const t = await render(
    <DateTimeField name="field" label="Expires" value="2027-07-14" onChange={noop} onClear={noop} mode="date" scheme="dark" stated="Doesn’t expire" />,
  );

  expect(inputOf(t)?.props.value).toBe('2027-07-14');
  expect(textIn(t)).not.toContain('Doesn’t expire');
});

/** What the empty field says and hides: the word, the input's opacity and what a screen reader hears. */
function emptiness(t: RenderResult) {
  const input = inputOf(t);
  return { notSet: textIn(t).includes('Not set'), opacity: input?.props.style.opacity, heard: input?.props['aria-label'] };
}

it.each(['date', 'time'] as const)('reads Not set over an unseen input while it is empty (%s)', async (mode) => {
  const t = await render(<DateTimeField name="field" label="Start" value={null} onChange={noop} onClear={noop} mode={mode} scheme="dark" />);

  expect(emptiness(t)).toEqual({ notSet: true, opacity: 0, heard: 'Start: Not set' });
  const word = (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).find((n) => n.children[0] === 'Not set');
  expect(word?.props.style).toBe(makeStyles('dark').formFieldNotSet);
  // The word is laid over the input, so it must let the click through, or the field cannot be opened.
  const overlay = (t.root ? t.root.queryAll((n) => n.type === 'View') : []).find((n) => n.children[0] === word);
  expect(StyleSheet.flatten(overlay?.props.style)).toMatchObject({ position: 'absolute', pointerEvents: 'none' });
  expect(clearOf(t, 'Start')).toBeUndefined();
});

it('gives the input its own look back while the diver is in it, and the word once it is left empty', async () => {
  const t = await render(<DateTimeField name="field" label="Start" value="" onChange={noop} onClear={noop} mode="time" scheme="light" />);

  await fireEvent(inputOf(t) as never, 'focus');
  expect(emptiness(t)).toEqual({ notSet: false, opacity: 1, heard: 'Start: Not set' });

  await fireEvent(inputOf(t) as never, 'blur');
  expect(emptiness(t)).toEqual({ notSet: true, opacity: 0, heard: 'Start: Not set' });
});

it('shows a value it holds, whether the diver is in the field or not', async () => {
  const t = await render(<DateTimeField name="field" label="Start" value="09:40" onChange={noop} onClear={noop} mode="time" scheme="light" />);
  expect(emptiness(t)).toEqual({ notSet: false, opacity: 1, heard: 'Start' });

  await fireEvent(inputOf(t) as never, 'focus');
  await fireEvent(inputOf(t) as never, 'blur');
  expect(emptiness(t)).toEqual({ notSet: false, opacity: 1, heard: 'Start' });
});

it('says its words rather than Not set when it has words', async () => {
  const t = await render(
    <DateTimeField name="field" label="Expires" value={null} onChange={noop} onClear={noop} mode="date" scheme="dark" stated="Doesn’t expire" />,
  );

  expect(textIn(t)).toContain('Doesn’t expire');
  expect(textIn(t)).not.toContain('Not set');
});
