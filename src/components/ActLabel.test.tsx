import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { makeStyles } from '../theme/styles';
import { ActLabel } from './ActLabel';

const styles = makeStyles('dark');
const flat = (style: unknown) => StyleSheet.flatten(style as never) ?? {};
type Host = { parent: Host; children: Host[]; type: string; props: { testID?: string; style?: unknown } };
const word = () => screen.getByText('Save site') as unknown as Host;

it('is the word alone at rest', async () => {
  const t = await render(<ActLabel styles={styles} running={false} labelStyle={styles.actionLabel} label="Save site" />);
  expect(t.toJSON()).toMatchObject({ type: 'Text', children: ['Save site'] });
  expect(screen.queryByTestId('busy-ring')).toBeNull();
});

it('keeps the word and puts the ring before it while the act runs', async () => {
  await render(<ActLabel styles={styles} running labelStyle={styles.actionLabel} label="Save site" />);
  const row = word().parent;
  expect(row.children.map((child) => child.props.testID ?? child.type)).toEqual(['busy-ring', 'Text']);
  expect(flat(row.props.style)).toMatchObject({ flexDirection: 'row', alignItems: 'center', gap: 10 });
  expect(flat(word().props.style)).toMatchObject(flat(styles.actionLabel));
});

it('stands closer in a pill', async () => {
  await render(<ActLabel styles={styles} running inPill labelStyle={styles.outlinePillLabelBoxed} label="Save site" />);
  expect(flat(word().parent.props.style)).toMatchObject({ flexDirection: 'row', alignItems: 'center', gap: 8 });
});

// A long word at a large text size: in a row, a text that may not shrink keeps its own width and runs
// out of the control by the width of the ring.
it.each([false, true])('lets a long word wrap beside the ring (in a pill: %s)', async (inPill) => {
  await render(<ActLabel styles={styles} running inPill={inPill} labelStyle={styles.actionLabel} label="Save site" />);
  expect(flat(word().props.style).flexShrink).toBe(1);
  expect(flat(word().parent.props.style).flexShrink).toBe(1);
});
