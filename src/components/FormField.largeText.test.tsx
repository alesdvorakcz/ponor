import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { createRef } from 'react';
import { StyleSheet, type TextInputInstance, type TextStyle } from 'react-native';

import { setActiveLanguage } from '../i18n';
import { setTextSize } from '../testing/textSize';
import { themeFor } from '../theme/resolve';
import { FormField, type FormFieldProps } from './FormField';

// #200: what a typed row is at a large text size. `FormField.test.tsx` is the ordinary one.
beforeEach(() => {
  setTextSize(3.571);
  setActiveLanguage('en');
});

const field = (props: Partial<FormFieldProps>) => render(<FormField label="Course" value="" onChange={() => {}} scheme="light" {...props} />);
const textsOf = (t: RenderResult) => t.root!.queryAll((n) => n.type === 'Text');
const wordsOf = (node: { children: unknown[] }) => node.children.filter((c): c is string => typeof c === 'string').join('').replace(/\u2060/g, '');
const copyOf = (t: RenderResult, words: string) => textsOf(t).find((n) => wordsOf(n) === words);
const inputOf = (t: RenderResult) => t.root!.queryAll((n) => n.type === 'TextInput')[0]!;
const styleOf = (node: { props: { style?: unknown } } | undefined) => StyleSheet.flatten(node?.props.style as never) as TextStyle;
const ink = themeFor('light').fg;
const muted = themeFor('light').fgMuted;

it('reads a typed value whole, on as many lines as it takes', async () => {
  const t = await field({ value: 'Advanced Open Water Diver' });
  const copy = copyOf(t, 'Advanced Open Water Diver');
  expect(copy?.props.numberOfLines).toBeUndefined();
  expect(styleOf(copy)).toMatchObject({ color: ink, textAlign: 'left' });
  // One of the two is read, never both: the input lies over the copy and keeps its ink to itself.
  expect(styleOf(inputOf(t))).toMatchObject({ position: 'absolute', color: 'transparent', textAlign: 'left' });
  expect(inputOf(t).props.value).toBe('Advanced Open Water Diver');
});

it('gives the value back to the input while the diver is in it, on one line', async () => {
  const t = await field({ value: 'Advanced Open Water Diver' });
  await act(async () => void (await fireEvent(inputOf(t), 'focus')));
  expect(styleOf(inputOf(t)).color).toBe(ink);
  const copy = copyOf(t, 'Advanced Open Water Diver');
  expect(copy?.props.numberOfLines).toBe(1);
  expect(styleOf(copy).color).toBe('transparent');
});

it('keeps the input in its place as the diver comes and goes, so the keyboard stays', async () => {
  const t = await field({ value: '21', unit: '°C', mono: true });
  const before = inputOf(t);
  await act(async () => void (await fireEvent(before, 'focus')));
  expect(inputOf(t)).toBe(before);
});

it('sets a figure whole and in mono, with its unit after it', async () => {
  const t = await field({ label: 'Water temp', value: '21', unit: '°C', mono: true });
  const copy = copyOf(t, '21')!;
  expect(styleOf(copy).fontFamily).toMatch(/Mono/);
  const line = copy.parent!.children.map((n) => (typeof n === 'string' ? n : wordsOf(n)));
  expect(line).toEqual(['21', '°C']);
});

it('reads Not set in muted ink where the value would begin, and no unit', async () => {
  const t = await field({ label: 'Water temp', unit: '°C', mono: true });
  const copy = copyOf(t, 'Not set');
  expect(styleOf(copy)).toMatchObject({ color: muted, textAlign: 'left' });
  expect(styleOf(copy).fontFamily).not.toMatch(/Mono/);
  expect(copyOf(t, '°C')).toBeUndefined();
  // ...said once, and by the input: the copy is for the eye.
  expect(inputOf(t).props.accessibilityValue).toEqual({ text: 'Not set' });
  expect(textsOf(t).filter((n) => wordsOf(n) === 'Not set')).toHaveLength(1);
});

it('shows a hint of the field’s own in the same place, once', async () => {
  const t = await field({ label: 'Dives before Ponor', placeholder: '0' });
  expect(styleOf(copyOf(t, '0')).color).toBe(muted);
  expect(inputOf(t).props.placeholderTextColor).toBe('transparent');
  await act(async () => void (await fireEvent(inputOf(t), 'focus')));
  expect(copyOf(t, '0')).toBeUndefined();
  expect(inputOf(t).props.placeholderTextColor).toBe(muted);
});

it('never copies a password', async () => {
  const t = await field({ label: 'Password', value: 'correct horse', secureTextEntry: true });
  expect(textsOf(t).some((n) => wordsOf(n).includes('correct'))).toBe(false);
  // Its dots are the input's own, so the input keeps its ink.
  expect(styleOf(inputOf(t)).color).toBe(ink);
});

it('puts a carried value’s mark before the copy, and keeps its room in the input', async () => {
  const t = await field({ label: 'Buddy', value: 'Jana', carried: true });
  const copy = copyOf(t, 'Jana')!;
  expect(copy.queryAll((n) => n.props?.name === 'return')).toHaveLength(1);
  expect(t.root!.queryAll((n) => n.props?.name === 'return')).toHaveLength(1);
  expect(styleOf(inputOf(t)).paddingLeft).toBe(24);
});

it('leaves a block of text as it is: it wraps already', async () => {
  const t = await field({ label: 'Notes', value: 'A long note', multiline: true });
  expect(copyOf(t, 'A long note')).toBeUndefined();
  expect(styleOf(inputOf(t)).color).toBe(ink);
  expect(styleOf(inputOf(t)).position).toBeUndefined();
});

it('draws no copy at an ordinary size', async () => {
  setTextSize(1.353);
  const t = await field({ value: 'Advanced Open Water Diver' });
  expect(copyOf(t, 'Advanced Open Water Diver')).toBeUndefined();
  expect(styleOf(inputOf(t)).color).toBe(ink);
});

it('keeps a carried value where it stands as its first letter changes', async () => {
  // The form drops `carried` with the first letter typed, which takes the mark away.
  const t = await field({ label: 'Buddy', value: 'Jana', carried: true });
  await act(async () => void (await fireEvent(inputOf(t), 'focus')));
  await t.rerender(<FormField label="Buddy" value="Jan" onChange={() => {}} scheme="light" carried={false} />);
  expect(t.root!.queryAll((n) => n.props?.name === 'return')).toHaveLength(0);
  expect(styleOf(inputOf(t)).paddingLeft).toBe(24);
  await act(async () => void (await fireEvent(inputOf(t), 'blur')));
  expect(styleOf(inputOf(t)).paddingLeft).toBeUndefined();
});

it('leaves the caret where a press put it: the empty part is after the value here', async () => {
  const ref = createRef<TextInputInstance>();
  const t = await render(<FormField ref={ref} label="Course" value="Advanced" onChange={() => {}} scheme="light" />);
  const setSelection = jest.fn();
  ref.current!.setSelection = setSelection;
  const input = inputOf(t);
  await act(async () => void (await fireEvent(input, 'focus')));
  await act(async () => void (await fireEvent(input, 'selectionChange', { nativeEvent: { selection: { start: 0, end: 0 } } })));
  expect(setSelection).not.toHaveBeenCalled();
});
