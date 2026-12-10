// `ConfirmSheet` reads `useSafeAreaInsets()` to stand above the home indicator; the package's own
// Jest mock reports zero insets (the arrangement EmptyState.test.tsx records).
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { fireEvent, render, screen } from '@testing-library/react-native';

import { heldStyleOf } from '../testing/pressableStyleOf';
import { themeFor } from '../theme/resolve';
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

// #5: the sheet's groups stand on `sheet`, which `surface` barely differs from in dark — so a held
// action fills `border`, the fill every sheet action takes.
it('fills a held action and a held Cancel with border', async () => {
  await open();
  for (const name of ['Share with the community', 'Cancel']) {
    expect([name, heldStyleOf(screen.getByRole('button', { name })).backgroundColor]).toEqual([name, themeFor('dark').border]);
  }
});

it('Cancel and the scrim call onClose only', async () => {
  const calls = await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(calls).toEqual(['close']);
  await fireEvent.press(screen.getByLabelText('Close', { includeHiddenElements: true }));
  expect(calls).toEqual(['close', 'close']);
});

/** The props the sheet is rendered with, `visible` aside — one place, so a re-render changes only that. */
function sheet(visible: boolean, calls: string[]) {
  return (
    <ConfirmSheet
      scheme="dark"
      visible={visible}
      line="Everyone will see this place."
      actionLabel="Share with the community"
      onAction={() => calls.push('action')}
      onClose={() => calls.push('close')}
    />
  );
}

it('a second press before the sheet closes does nothing, and the next opening acts again', async () => {
  // Two taps can land before the parent re-renders with the sheet closed: a guest's double tap
  // would open the account page twice.
  const calls: string[] = [];
  const view = await render(sheet(true, calls));
  const action = screen.getByRole('button', { name: 'Share with the community' });
  await fireEvent.press(action);
  await fireEvent.press(action);
  expect(calls).toEqual(['action', 'close']);

  await view.rerender(sheet(false, calls));
  await view.rerender(sheet(true, calls));
  await fireEvent.press(screen.getByRole('button', { name: 'Share with the community' }));
  expect(calls).toEqual(['action', 'close', 'action', 'close']);
});
