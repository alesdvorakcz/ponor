import { fireEvent, render, screen } from '@testing-library/react-native';

import { ActionsSheet } from './ActionsSheet';
import { MoreButton } from './MoreButton';

// The dive detail's own sheet tests (DiveDetailScreen.test.tsx) pin the look through the screen; this
// pins the component's contract: what it draws from its props, and what each press calls.

const GLYPH = { ios: 'pencil', android: 'edit' } as const;

async function sheet(over: Partial<React.ComponentProps<typeof ActionsSheet>> = {}) {
  const calls: string[] = [];
  const props: React.ComponentProps<typeof ActionsSheet> = {
    scheme: 'light',
    visible: true,
    title: 'Title',
    meta: 'meta line',
    actions: [
      { key: 'a', label: 'First', meta: 'first meta', glyph: GLYPH, onPress: () => calls.push('a') },
      { key: 'b', label: 'Second', glyph: GLYPH, onPress: () => calls.push('b') },
    ],
    onClose: () => calls.push('close'),
    onDismiss: () => calls.push('dismiss'),
    ...over,
  };
  await render(<ActionsSheet {...props} />);
  return { calls };
}

it('draws the title, the meta line, each action and Cancel', async () => {
  await sheet();
  expect(screen.getByText('Title')).toBeTruthy();
  expect(screen.getByText('meta line')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'First' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Second' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
});

it('an action’s meta is drawn and read as its hint; an action without one has neither', async () => {
  await sheet();
  expect(screen.getByText('first meta')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'First' }).props.accessibilityHint).toBe('first meta');
  expect(screen.getByRole('button', { name: 'Second' }).props.accessibilityHint).toBeUndefined();
});

it('an action calls its own onPress; Cancel and the scrim call onClose', async () => {
  const { calls } = await sheet();
  await fireEvent.press(screen.getByRole('button', { name: 'Second' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await fireEvent.press(screen.getByLabelText('Close', { includeHiddenElements: true }));
  expect(calls).toEqual(['b', 'close', 'close']);
});

it('draws nothing while not visible', async () => {
  await sheet({ visible: false });
  expect(screen.queryByText('Title')).toBeNull();
});

it('a place with no meta line draws no meta text', async () => {
  await sheet({ meta: undefined });
  expect(screen.queryByText('meta line')).toBeNull();
});

it('MoreButton says its label, calls onPress, and is inert while disabled', async () => {
  const onPress = jest.fn();
  const { rerender } = await render(<MoreButton scheme="light" label="More actions" onPress={onPress} disabled={false} />);
  await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  await rerender(<MoreButton scheme="light" label="More actions" onPress={onPress} disabled />);
  await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});
