import { fireEvent, render } from '@testing-library/react-native';

import { makeStyles } from '../theme/styles';
import { themeFor } from '../theme/resolve';
import { FillInCard } from './FillInCard';

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

const styles = makeStyles('dark');

it('says what is missing under the title, in the long words', async () => {
  const t = await render(
    <FillInCard styles={styles} scheme="dark" missing={['maxDepth', 'duration', 'endPressure']} onPress={() => {}} />,
  );
  const texts = t.root!.queryAll((n) => n.type === 'Text').flatMap((n) => n.children);
  expect(texts).toEqual(['Fill in what’s missing', 'max depth · duration · end pressure']);
});

it('is one button whose label carries both lines, and it presses', async () => {
  const onPress = jest.fn();
  const t = await render(<FillInCard styles={styles} scheme="dark" missing={['site']} onPress={onPress} />);
  // The card's own Pressable is the root, which `queryAll` does not include.
  const [button] = [t.root!, ...t.root!.queryAll(() => true)].filter(
    (n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === 'Fill in what’s missing, site',
  );
  expect(button).toBeDefined();
  await fireEvent.press(button!);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('wears the map card’s frame, in surface and ink', async () => {
  const t = await render(<FillInCard styles={styles} scheme="dark" missing={['site']} onPress={() => {}} />);
  const card = [t.root!, ...t.root!.queryAll(() => true)].find((n) => flat(n.props.style).minHeight === 56)!;
  expect(flat(card.props.style).backgroundColor).toBe(themeFor('dark').surface);
  expect(flat(card.props.style)).toEqual(flat(styles.detailFillCard));
});
