import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Text } from 'react-native';

import { makeStyles } from '../theme/styles';
import { SettingsHubRow } from './SettingsHubRow';

const styles = makeStyles('dark');

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

const texts = (t: RenderResult) => t.root!.queryAll((n) => n.type === 'Text' || (n.type as unknown) === Text);
const textNamed = (t: RenderResult, words: string) => texts(t).find((n) => n.children.join('') === words)!;
const button = (t: RenderResult) =>
  [t.root!, ...t.root!.queryAll(() => true)].find((n) => n.props?.accessibilityRole === 'button')!;

it('draws the label, the value and the page mark', async () => {
  const t = await render(
    <SettingsHubRow label="Account & data" value="jana@example.com" announce="Open account & data" onPress={() => {}} scheme="dark" />,
  );
  expect(textNamed(t, 'Account & data')).toBeDefined();
  expect(textNamed(t, 'jana@example.com')).toBeDefined();
  // The mark is drawn (an svg), and hidden from screen readers like every RowMark.
  expect(t.root!.queryAll((n) => n.props?.accessibilityElementsHidden === true).length).toBeGreaterThan(0);
});

it('sets a count or an address in mono and a summary in sans', async () => {
  const mono = await render(<SettingsHubRow label="My gear" value="12" mono announce="Open my gear" onPress={() => {}} scheme="dark" />);
  expect(flat(textNamed(mono, '12').props.style)).toMatchObject(flat(styles.settingsHelpAddress));
  const sans = await render(
    <SettingsHubRow label="Preferences" value="Metric · Light" announce="Open preferences" onPress={() => {}} scheme="dark" />,
  );
  expect(flat(textNamed(sans, 'Metric · Light').props.style)).toMatchObject(flat(styles.settingsLocationStatus));
});

it('draws only the mark when there is no value', async () => {
  const t = await render(<SettingsHubRow label="About" announce="Open about" onPress={() => {}} scheme="dark" />);
  expect(texts(t).map((n) => n.children.join(''))).toEqual(['About']);
  expect(t.root!.queryAll((n) => n.props?.accessibilityElementsHidden === true).length).toBeGreaterThan(0);
});

it('keeps the label whole and gives the value one line', async () => {
  const t = await render(
    <SettingsHubRow label="Account & data" value="a-very-long-address@example.com" announce="Open account & data" onPress={() => {}} scheme="dark" />,
  );
  expect(textNamed(t, 'a-very-long-address@example.com').props.numberOfLines).toBe(1);
  expect(flat(textNamed(t, 'a-very-long-address@example.com').props.style).flexShrink).toBe(1);
  expect(textNamed(t, 'Account & data').props.numberOfLines).toBeUndefined();
  expect(flat(textNamed(t, 'Account & data').props.style).flexShrink).toBe(0);
});

it('announces what pressing does, then the value', async () => {
  const t = await render(
    <SettingsHubRow label="Account & data" value="jana@example.com" announce="Open account & data" onPress={() => {}} scheme="dark" />,
  );
  expect(button(t).props.accessibilityLabel).toBe('Open account & data, jana@example.com');
  const bare = await render(<SettingsHubRow label="About" announce="Open about" onPress={() => {}} scheme="dark" />);
  expect(button(bare).props.accessibilityLabel).toBe('Open about');
});

it('calls onPress when pressed', async () => {
  const onPress = jest.fn();
  const t = await render(<SettingsHubRow label="About" announce="Open about" onPress={onPress} scheme="dark" />);
  await fireEvent.press(button(t));
  expect(onPress).toHaveBeenCalledTimes(1);
});
