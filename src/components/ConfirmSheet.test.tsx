// `ConfirmSheet` reads `useSafeAreaInsets()` to stand above the home indicator; the package's own
// Jest mock reports zero insets (the arrangement EmptyState.test.tsx records).
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { fireEvent, render, screen } from '@testing-library/react-native';

import { ConfirmSheet } from './ConfirmSheet';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);

async function open() {
  const calls: string[] = [];
  await render(
    <ConfirmSheet
      scheme="dark"
      visible
      line="Everyone will see this place."
      actionLabel="Share with the community"
      onAction={() => calls.push('action')}
      onClose={() => calls.push('close')}
    />,
  );
  return calls;
}

it('shows the line and the action', async () => {
  await open();
  expect(screen.getByText('Everyone will see this place.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Share with the community' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
});

it('the action calls onAction then onClose', async () => {
  const calls = await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Share with the community' }));
  expect(calls).toEqual(['action', 'close']);
});

it('Cancel and the scrim call onClose only', async () => {
  const calls = await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(calls).toEqual(['close']);
  await fireEvent.press(screen.getByLabelText('Close', { includeHiddenElements: true }));
  expect(calls).toEqual(['close', 'close']);
});
