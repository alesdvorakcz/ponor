import { Alert } from 'react-native';

import { notify } from './notify';

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
afterEach(() => alertSpy.mockClear());

/** The buttons the one `Alert.alert` call was handed. */
function buttons(): { text?: string; style?: string; onPress?: () => void }[] {
  return (alertSpy.mock.calls[0]?.[2] ?? []) as { text?: string; style?: string; onPress?: () => void }[];
}

it('raises the platform alert with the title, the body and one OK as its way out', () => {
  notify({ title: 'Not a dive computer export', body: 'Check you picked the right file.', okLabel: 'OK' });
  expect(alertSpy).toHaveBeenCalledTimes(1);
  expect(alertSpy.mock.calls[0]?.slice(0, 2)).toEqual(['Not a dive computer export', 'Check you picked the right file.']);
  expect(buttons()).toEqual([{ text: 'OK', style: 'cancel' }]);
});

it('puts the action first and OK last as the cancel style, and runs the action only when pressed', () => {
  const onPress = jest.fn();
  notify({ title: 'Already on dive #47', body: 'Delete it and try again.', okLabel: 'OK', action: { label: 'Show dive #47', onPress } });
  const [action, ok] = buttons();
  expect(action?.text).toBe('Show dive #47');
  expect(action?.style).toBeUndefined();
  expect(ok).toEqual({ text: 'OK', style: 'cancel' });
  expect(onPress).not.toHaveBeenCalled();
  action?.onPress?.();
  expect(onPress).toHaveBeenCalledTimes(1);
});
