import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text, View } from 'react-native';

import { InfoSheetProvider, useInfoSheet } from './InfoSheet';

// Final review, #46: on iOS a Modal keeps drawing its children while it fades out, so a sheet that
// dropped its content on Close collapsed to a bare *Close* for the length of the fade. Jest's own
// Modal unmounts what it hides, which would hide that; this stand-in draws its children whatever
// `visible` says, so the test sees what the device draws during the fade.
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View: MockView } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (
      <MockView accessibilityState={{ expanded: visible }} accessibilityLabel="modal">
        {children}
      </MockView>
    ),
  };
});

function Opener() {
  const sheet = useInfoSheet();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="open" onPress={() => sheet.open({ kind: 'field', key: 'timeIn' })}>
      <Text>open</Text>
    </Pressable>
  );
}

it('keeps its words while it fades out after Close', async () => {
  await render(
    <InfoSheetProvider scheme="dark">
      <View>
        <Opener />
      </View>
    </InfoSheetProvider>,
  );
  await act(async () => {
    fireEvent.press(screen.getByLabelText('open'));
  });
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
  });
  expect(screen.getByLabelText('modal').props.accessibilityState).toEqual({ expanded: false });
  expect(screen.getByText('When you went under.')).toBeTruthy();
});
