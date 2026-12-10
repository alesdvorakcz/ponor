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

it('dims as a whole and refuses while disabled', async () => {
  const onPress = jest.fn();
  await render(
    <OutlinePill label="Save" disabled onPress={onPress} scheme="dark" />,
  );
  const button = screen.getByRole('button', { name: 'Save' });
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
  expect(button.props.accessibilityState).toMatchObject({ disabled: true });
});

// The three looks a pill can have apart from pressed: a disabled destroying pill must not read as an enabled one.
it('tells an enabled destroying, a disabled destroying and a disabled plain pill apart', async () => {
  const look = async (props: { destroys?: boolean; disabled?: boolean }) => {
    await render(<OutlinePill label="Act" onPress={() => {}} scheme="dark" {...props} />);
    const text = screen.getByText('Act');
    const pill = text.parent as unknown as { props: { style: unknown } };
    const looks = { color: flat(text.props.style).color, opacity: flat(pill.props.style).opacity };
    await screen.unmount();
    return looks;
  };
  expect(await look({ destroys: true })).toEqual({ color: theme.fgMuted, opacity: undefined });
  expect(await look({ destroys: true, disabled: true })).toEqual({ color: theme.fgMuted, opacity: 0.4 });
  expect(await look({ disabled: true })).toEqual({ color: theme.fg, opacity: 0.4 });
});

it('shows no pressed fill while disabled', async () => {
  await render(<OutlinePill label="Off" disabled onPress={() => {}} scheme="dark" />);
  await fireEvent(screen.getByRole('button', { name: 'Off' }), 'responderGrant', {
    persist: () => {},
    nativeEvent: {},
    touchHistory: { touchBank: [] },
  });
  const pill = screen.getByText('Off').parent as unknown as { props: { style: unknown } };
  expect(flat(pill.props.style).backgroundColor).toBeUndefined();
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
