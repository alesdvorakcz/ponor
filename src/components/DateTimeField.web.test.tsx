import { fireEvent, render, type RenderResult } from '@testing-library/react-native';

import { makeStyles } from '../theme/styles';
import { DateTimeField } from './DateTimeField.web';

/**
 * The browser's date field (#26), for #144's value in words. A date input cannot show words, so while
 * the field says *Doesn't expire* the words stand where the input is, with the field's ×; a date is
 * typed after ×.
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
