import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, TextInput, View } from 'react-native';

import { CONDITION_SCALE_VALUES } from '../domain/types';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { makeStyles } from '../theme/styles';
import { FieldLabel } from './FieldLabel';
import { FormField } from './FormField';
import { InfoSheetProvider } from './InfoSheet';
import { OptionChips } from './OptionChips';

const styles = makeStyles('dark');
const flat = (style: unknown) => StyleSheet.flatten(style as never) ?? {};

const inProvider = (node: React.ReactNode) =>
  render(
    <InfoSheetProvider scheme="dark">
      <View>{node}</View>
    </InfoSheetProvider>,
  );

it('puts a mark after the label that announces the field and opens its sheet', async () => {
  await inProvider(<FieldLabel label="Avg depth" info="avgDepth" scheme="dark" />);
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'About Avg depth' }));
  });
  expect(screen.getByText('Your depth averaged over the whole dive — not half the maximum.')).toBeTruthy();
});

it('announces the field, not the row: a sidemount’s Left row says Pressure', async () => {
  await inProvider(<FieldLabel label="Left" info="pressure" scheme="dark" />);
  expect(screen.getByRole('button', { name: 'About Pressure' })).toBeTruthy();
});

// §0.5: 48 pt to press, around a 17 pt drawing — the box is real (negative margins keep the
// drawing's footprint), not hitSlop, which a parent's bounds can cut off.
it('gives the mark a 48 pt target around its drawing', async () => {
  await inProvider(<FieldLabel label="Avg depth" info="avgDepth" scheme="dark" />);
  const target = flat(screen.getByRole('button', { name: 'About Avg depth' }).props.style);
  expect(target).toMatchObject({ width: 48, height: 48, marginHorizontal: -15.5, marginVertical: -15.5 });
});

// The target reaches 15.5 pt past the drawing; the row keeps at least that much clear before the
// value slot, so a press meant for the value never opens the sheet.
it('keeps the value slot clear of the mark’s target', () => {
  const clear = (styles.formFieldRow.gap as number) + (flat(styles.formFieldLabelInfo).marginRight as number);
  expect(clear).toBeGreaterThanOrEqual(16);
});

// Final review: a Czech label that wraps keeps its mark on its first line, not between its lines.
// Archivo's 15 pt line is 16.3 pt tall and the drawing 17, so top-aligned the two centres sit within
// half a point. A label led by a 24 pt figure glyph keeps the pair centred on the glyph instead.
it('sits the mark on a wrapped label’s first line', async () => {
  await inProvider(<FieldLabel label="Teplota vody na hladině i u dna" info="timeIn" scheme="dark" />);
  const pair = screen.getByRole('button', { name: 'About Time in' }).parent;
  expect(flat(pair?.props.style).alignItems).toBe('flex-start');
});

it('keeps a glyph-led label and its mark centred on the glyph', async () => {
  await inProvider(<FieldLabel label="Avg depth" info="avgDepth" scheme="dark" leading={<View style={{ width: 24, height: 24 }} />} />);
  const pair = screen.getByRole('button', { name: 'About Avg depth' }).parent;
  expect(flat(pair?.props.style).alignItems).toBe('center');
});

// A text row's card focuses its input on any press it takes, the label's included. A press on the
// mark is the mark's alone: the sheet opens and the keyboard does not.
it('opens the sheet without focusing the field’s input', async () => {
  const focus = (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
  await inProvider(<FormField label="Avg depth" info="avgDepth" value="" onChange={() => {}} scheme="dark" />);
  const before = focus.mock.calls.length;
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'About Avg depth' }));
  });
  expect(screen.getByText('Your depth averaged over the whole dive — not half the maximum.')).toBeTruthy();
  expect(focus.mock.calls.length).toBe(before);
});

it('draws in muted ink only — no hue, nothing §0.1 would flag', async () => {
  const t = await inProvider(<FieldLabel label="Avg depth" info="avgDepth" scheme="dark" />);
  expect(unexpectedGraphics(t, 'dark')).toEqual([]);
});

it('renders exactly today’s label without info', async () => {
  await render(
    <View>
      <FieldLabel label="Max depth" scheme="dark" />
    </View>,
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(flat(screen.getByText('Max depth').props.style)).toEqual(flat(styles.formFieldLabel));
});

it('hands a scale’s sheet the picked option', async () => {
  await inProvider(
    <OptionChips label="Waves" value={2} options={CONDITION_SCALE_VALUES} displayLabel={String} onChange={() => {}} scheme="dark" info="waves" />,
  );
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'About Waves' }));
  });
  expect(flat(screen.getByText('Medium').props.style)).toEqual(flat(styles.infoStepLabelChosen));
});

it('hands a scale’s sheet nothing when nothing is picked', async () => {
  await inProvider(
    <OptionChips label="Waves" value={null} options={CONDITION_SCALE_VALUES} displayLabel={String} onChange={() => {}} scheme="dark" info="waves" />,
  );
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'About Waves' }));
  });
  expect(flat(screen.getByText('Medium').props.style)).toEqual(flat(styles.infoStepLabel));
});
