import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { themeFor } from '../theme/resolve';
import { OutlinePill } from './OutlinePill';

const flat = (style: unknown) => StyleSheet.flatten(style as never) ?? {};
const theme = themeFor('dark');

it('is a 48 pt button holding a 36 pt bordered pill', async () => {
  await render(
    <OutlinePill label="Near me" onPress={() => {}} scheme="dark" />,
  );
  const button = screen.getByRole('button', { name: 'Near me' });
  expect(flat(button.props.style)).toMatchObject({
    minHeight: 48,
    minWidth: 48,
  });
  const pill = screen.getByText('Near me').parent as unknown as {
    props: { style: unknown };
  };
  expect(flat(pill.props.style)).toMatchObject({
    minHeight: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
  });
  expect(flat(screen.getByText('Near me').props.style)).toMatchObject({
    color: theme.fg,
    fontSize: 13.5,
  });
});

it('mutes its words when it destroys', async () => {
  await render(
    <OutlinePill label="Remove" destroys onPress={() => {}} scheme="dark" />,
  );
  expect(flat(screen.getByText('Remove').props.style).color).toBe(
    theme.fgMuted,
  );
});

it('mutes and refuses while disabled', async () => {
  const onPress = jest.fn();
  await render(
    <OutlinePill label="Save" disabled onPress={onPress} scheme="dark" />,
  );
  expect(flat(screen.getByText('Save').props.style).color).toBe(theme.fgMuted);
  const button = screen.getByRole('button', { name: 'Save' });
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
  expect(button.props.accessibilityState).toMatchObject({ disabled: true });
});

it('presses', async () => {
  const onPress = jest.fn();
  await render(<OutlinePill label="Go" onPress={onPress} scheme="dark" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Go' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('announces announce, not the label with its plus', async () => {
  await render(
    <OutlinePill
      label="+ Add a certification"
      announce="Add a certification"
      onPress={() => {}}
      scheme="dark"
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Add a certification' }),
  ).toBeTruthy();
});

// #5: a bordered pill fills `surface` while held — through `pressedStyle`, the one owner of the fills.
it('fills its pill with surface while held', async () => {
  await render(<OutlinePill label="Hold" onPress={() => {}} scheme="dark" />);
  const pill = () => screen.getByText('Hold').parent as unknown as { props: { style: unknown } };
  expect(flat(pill().props.style).backgroundColor).toBeUndefined();
  await fireEvent(screen.getByRole('button', { name: 'Hold' }), 'responderGrant', {
    persist: () => {},
    nativeEvent: {},
    touchHistory: { touchBank: [] },
  });
  expect(flat(pill().props.style).backgroundColor).toBe(theme.surface);
});

it('carries a line-size › when it opens a page', async () => {
  await render(
    <OutlinePill label="Open" mark="page" onPress={() => {}} scheme="dark" />,
  );
  expect(
    flat(
      screen.getByTestId('row-mark-page', { includeHiddenElements: true }).props
        .style,
    ).width,
  ).toBe(7);
});
