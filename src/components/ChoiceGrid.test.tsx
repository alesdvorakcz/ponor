import { render } from '@testing-library/react-native';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { setTextSize } from '../testing/textSize';
import { makeStyles } from '../theme/styles';
import { ChoiceGrid, type ChoiceGridProps } from './ChoiceGrid';

// What `OptionChips` and `TokenChips` share is tested through them. This is the one thing the grid decides
// by itself: how the tiles are laid out at a large text size (#261, the owner's pick 1 A).
type Weather = 'sunny' | 'cloudy' | 'overcast' | 'rainy';
const grid = (props: Partial<ChoiceGridProps<Weather>> = {}) =>
  render(
    <ChoiceGrid<Weather>
      label="Weather"
      options={['sunny', 'cloudy', 'overcast', 'rainy']}
      displayLabel={(option) => option}
      scheme="dark"
      layout="tiles"
      columns={3}
      icon={(option) => <View testID={`drawing-${option}`} />}
      behaviour={() => ({ on: false, onPress: () => {}, role: 'button', state: { selected: false } })}
      extraTile={{ label: 'Add item', accessibilityLabel: 'Add item', onPress: () => {} }}
      {...props}
    />,
  );

it('lays tiles out in rows of columns at an ordinary size, the last one padded', async () => {
  setTextSize(1.353);
  const styles = makeStyles('dark');
  const t = await grid();
  const all = [t.root!, ...t.root!.queryAll(() => true)];
  expect(all.filter((n) => n.props?.style === styles.formTileRow)).toHaveLength(2);
  expect(all.filter((n) => n.props?.style === styles.formTileSpacer)).toHaveLength(1);
});

it('lays them out as chips at a large one: one wrapping row, each with its drawing before the word', async () => {
  setTextSize(3.571);
  const styles = makeStyles('dark', 3.571);
  const t = await grid();
  const row = t.root!;
  expect(row.props.style).toBe(styles.formChipRow);
  // All of them, the adding one last, and nothing that only pads a column.
  const chips = row.children.filter((n): n is Exclude<typeof n, string> => typeof n !== 'string');
  expect(chips.map((chip) => chip.props.accessibilityLabel)).toEqual(['Weather: sunny', 'Weather: cloudy', 'Weather: overcast', 'Weather: rainy', 'Add item']);
  for (const chip of chips) {
    expect(StyleSheet.flatten(chip.props.style as never) as ViewStyle).toMatchObject({ flexDirection: 'row', flex: 0, minHeight: 48 });
  }
  const [first] = chips;
  expect(first!.children.map((n) => (typeof n === 'string' ? n : (n.props.testID ?? n.type)))).toEqual(['drawing-sunny', 'Text']);
});

it('keeps a chip’s note under its word, after the drawing', async () => {
  setTextSize(3.571);
  const t = await grid({ behaviour: () => ({ on: false, onPress: () => {}, role: 'checkbox', state: { checked: false }, note: 'retired' }), extraTile: undefined });
  const [chip] = t.root!.children.filter((n): n is Exclude<typeof n, string> => typeof n !== 'string');
  const words = chip!.queryAll((n) => n.props?.style === makeStyles('dark', 3.571).formTileWords)[0];
  expect(words?.queryAll((n) => n.type === 'Text').map((n) => n.children.join(''))).toEqual(['sunny', 'retired']);
});
