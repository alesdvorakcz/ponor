import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet, Text } from 'react-native';

import { type Working } from '../format/working';
import { INFO_SHEET_MAX_SHARE, makeStyles } from '../theme/styles';
import { fonts } from '../theme/fonts';
import { InfoSheetProvider, useInfoSheet, type InfoContent } from './InfoSheet';

/** A button that opens `content` through the provider, the way a mark or a detail row does. */
function Opener({ content }: { content: InfoContent }) {
  const sheet = useInfoSheet();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="open" onPress={() => sheet.open(content)}>
      <Text>open</Text>
    </Pressable>
  );
}

async function openWith(content: InfoContent) {
  await render(
    <InfoSheetProvider scheme="dark">
      <Opener content={content} />
    </InfoSheetProvider>,
  );
  await act(async () => {
    fireEvent.press(screen.getByLabelText('open'));
  });
}

const styles = makeStyles('dark');
const flat = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) ?? {};

it('opens a field sheet: its title, what it is, where to find it, what Ponor does', async () => {
  await openWith({ kind: 'field', key: 'avgDepth' });
  expect(screen.getByText('Avg depth')).toBeTruthy();
  expect(screen.getByText('Your depth averaged over the whole dive — not half the maximum.')).toBeTruthy();
  expect(screen.getByText('Where to find it')).toBeTruthy();
  expect(screen.getByText('Your computer’s log of the dive. A depth gauge can’t tell you.')).toBeTruthy();
  expect(screen.getByText('What Ponor does with it')).toBeTruthy();
  expect(screen.getByText('With the gas you used and the duration, it gives your RMV.')).toBeTruthy();
});

it('lists a scale’s steps by their option names and inverts the picked one', async () => {
  await openWith({ kind: 'field', key: 'waves', chosen: 2 });
  expect(screen.getByText('Half a metre to a metre and a half; the boat rocks.')).toBeTruthy();
  expect(flat(screen.getByText('Medium'))).toMatchObject(flat({ props: { style: styles.infoStepLabelChosen } }));
  expect(flat(screen.getByText('Flat'))).toMatchObject(flat({ props: { style: styles.infoStepLabel } }));
});

it('inverts no step when nothing is picked, or the stored value is off the scale', async () => {
  for (const chosen of [null, 7]) {
    await openWith({ kind: 'field', key: 'current', chosen });
    for (const step of ['None', 'Light', 'Medium', 'Strong']) {
      expect(flat(screen.getByText(step))).toMatchObject(flat({ props: { style: styles.infoStepLabel } }));
    }
  }
});

it('sets a field named inside the text in italics', async () => {
  await openWith({ kind: 'field', key: 'visibility' });
  expect(flat(screen.getByText('Visibility distance')).fontFamily).toBe(fonts['sans-italic']);
});

// Found on the simulator: Archivo's italic registers in the same family as its regular face
// ("Archivo"), and iOS re-resolves a face by family, weight and fontStyle — so the italic's
// PostScript name alone came back upright. The style has to say italic too.
it('asks iOS for the italic face by style as well as by name', async () => {
  await openWith({ kind: 'field', key: 'visibility' });
  expect(flat(screen.getByText('Visibility distance')).fontStyle).toBe('italic');
});

const RMV: Working = {
  value: '14.8 l/min',
  mark: '=',
  lines: [
    { figure: '1680 l', note: 'gas used · 140 bar × 12 l' },
    { figure: '2.42 bar', note: 'at 14.2 m · 14.2 ÷ 10 + 1' },
  ],
  result: '1680 ÷ 2.42 ÷ 47 = 14.8 l/min',
  notes: ['2.42 bar is the pressure at your average depth.'],
};

it('opens a computed sheet: the value with its mark, the lead, this dive’s working and its notes', async () => {
  await openWith({ kind: 'computed', title: 'RMV', lead: 'How much you breathe in a minute.', working: RMV, why: 'Plan the next dive.' });
  expect(screen.getByText('RMV')).toBeTruthy();
  expect(screen.getByText('=')).toBeTruthy();
  expect(screen.getByText('14.8 l/min')).toBeTruthy();
  expect(screen.getByText('This dive')).toBeTruthy();
  expect(screen.getByText('2.42 bar')).toBeTruthy();
  expect(screen.getByText('at 14.2 m · 14.2 ÷ 10 + 1')).toBeTruthy();
  expect(screen.getByText('1680 ÷ 2.42 ÷ 47 = 14.8 l/min')).toBeTruthy();
  expect(screen.getByText('Why it matters')).toBeTruthy();
  expect(screen.getByText('2.42 bar is the pressure at your average depth.')).toBeTruthy();
});

it('shows ≈ in the value’s slot for a figure on an assumed size', async () => {
  await openWith({ kind: 'computed', title: 'RMV', lead: 'x', working: { ...RMV, mark: '≈' } });
  expect(screen.getByText('≈')).toBeTruthy();
});

it('closes on Close', async () => {
  await openWith({ kind: 'field', key: 'timeIn' });
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  });
  expect(screen.queryByText('When you went under.')).toBeNull();
});

it('closes on the scrim', async () => {
  await openWith({ kind: 'field', key: 'timeIn' });
  const scrims = screen.getAllByRole('button', { name: 'Close' });
  await act(async () => {
    fireEvent.press(scrims[0]!);
  });
  expect(screen.queryByText('When you went under.')).toBeNull();
});

it('caps the sheet’s scrolling body at 70 % of the screen', async () => {
  await openWith({ kind: 'field', key: 'current' });
  // Up from a step's sentence to the first ancestor that carries a height cap.
  let node: { parent: unknown; props: { style?: unknown } } | null = screen.getByText('Still water.');
  while (node !== null && typeof flat(node).maxHeight !== 'number') node = node.parent as typeof node;
  expect(node === null ? null : flat(node).maxHeight).toBe(INFO_SHEET_MAX_SHARE * 1334);
});

it('refuses to be used outside a provider', async () => {
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(render(<Opener content={{ kind: 'field', key: 'gas' }} />)).rejects.toThrow('InfoSheetProvider');
  spy.mockRestore();
});
