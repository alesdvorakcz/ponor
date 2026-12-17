// `ConfirmSheet` reads `useSafeAreaInsets()` to stand above the home indicator; the package's own
// Jest mock reports zero insets (the arrangement EmptyState.test.tsx records).
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { fireEvent, render, screen } from '@testing-library/react-native';

import { heldStyleOf } from '../testing/pressableStyleOf';
import { makeStyles } from '../theme/styles';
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
      actions={[{ key: 'share', label: 'Share with the community', onAction: () => calls.push('action') }]}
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
      actions={[{ key: 'share', label: 'Share with the community', onAction: () => calls.push('action') }]}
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

/** Two acts, each noting its own call, so a test can tell which one ran. */
function twoActs(visible: boolean, calls: string[]) {
  return (
    <ConfirmSheet
      scheme="dark"
      visible={visible}
      line="No position yet."
      actions={[
        { key: 'position', label: 'Set position', onAction: () => calls.push('position') },
        { key: 'private', label: 'Save for me only', onAction: () => calls.push('private') },
      ]}
      onClose={() => calls.push('close')}
    />
  );
}

it('draws each act under the line, a hairline above each, and Cancel apart', async () => {
  await render(twoActs(true, []));
  const words = ['No position yet.', 'Set position', 'Save for me only', 'Cancel'];
  const tree = JSON.stringify(screen.toJSON());
  const at = words.map((w) => tree.indexOf(w));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  // One hairline above each act, none elsewhere: count the views drawn in the divider's style.
  const divider = JSON.stringify(makeStyles('dark').confirmSheetDivider);
  expect(tree.split(`"style":${divider}`).length - 1).toBe(2);
  // Cancel stands in its own group, apart from the acts' group.
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect(screen.getByRole('button', { name: 'Save for me only' }).parent).not.toBe(cancel.parent);
});

it('an act calls its own handler, then onClose, once per opening', async () => {
  const calls: string[] = [];
  const view = await render(twoActs(true, calls));
  const act = screen.getByRole('button', { name: 'Save for me only' });
  await fireEvent.press(act);
  await fireEvent.press(act);
  expect(calls).toEqual(['private', 'close']);

  await view.rerender(twoActs(false, calls));
  await view.rerender(twoActs(true, calls));
  await fireEvent.press(screen.getByRole('button', { name: 'Save for me only' }));
  expect(calls).toEqual(['private', 'close', 'private', 'close']);
});

it('a press of one act shuts the others until it opens again', async () => {
  const calls: string[] = [];
  await render(twoActs(true, calls));
  await fireEvent.press(screen.getByRole('button', { name: 'Set position' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save for me only' }));
  expect(calls).toEqual(['position', 'close']);
});
