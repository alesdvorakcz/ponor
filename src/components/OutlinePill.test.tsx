import { fireEvent, render, screen } from '@testing-library/react-native';
import { processColor, StyleSheet } from 'react-native';

import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { OutlinePill, PillRow } from './OutlinePill';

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

// #153: an act on its way. The pressed pill keeps its word at full ink and gains the ring inside it.
describe('while its own act runs', () => {
  type Host = { parent: Host; children: Host[]; props: { testID?: string; style?: unknown } };

  it('holds the ring before its word, undimmed, and says it is busy', async () => {
    const onPress = jest.fn();
    await render(<OutlinePill label="Export as CSV" running disabled onPress={onPress} scheme="dark" />);
    const row = (screen.getByText('Export as CSV') as unknown as Host).parent;
    expect(row.children[0]!.props.testID).toBe('busy-ring');
    expect(flat(row.props.style)).toMatchObject({ gap: 8, flexShrink: 1 });
    expect(flat(row.parent.props.style)).toMatchObject({ borderWidth: 1, minHeight: 36 });
    expect(flat(row.parent.props.style).opacity).toBeUndefined();
    const button = screen.getByRole('button', { name: 'Export as CSV' });
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  // The pill is drawn in the theme it is handed, and the ring in it with it, not in the phone's own.
  it('turns its ring in the pill’s theme', async () => {
    const strokes = async (scheme: 'dark' | 'light') => {
      await render(<OutlinePill label="Export as CSV" running onPress={() => {}} scheme={scheme} />);
      const ring = screen.getByTestId('busy-ring') as unknown as { queryAll(p: (n: { type: string }) => boolean): { props: { stroke: { payload: unknown } } }[] };
      const drawn = ring.queryAll((n) => n.type === 'RNSVGCircle').map((n) => n.props.stroke.payload);
      await screen.unmount();
      return drawn;
    };
    for (const scheme of ['dark', 'light'] as const) {
      const { border, fg } = themeFor(scheme);
      expect(await strokes(scheme)).toEqual([processColor(border), processColor(fg)]);
    }
  });

  it('is shut by its own act alone, and is not busy for another’s', async () => {
    const onPress = jest.fn();
    await render(<OutlinePill label="Import dives" running onPress={onPress} scheme="dark" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Import dives' }));
    expect(onPress).not.toHaveBeenCalled();
    await screen.rerender(<OutlinePill label="Import dives" disabled onPress={onPress} scheme="dark" />);
    expect(screen.queryByTestId('busy-ring')).toBeNull();
    expect(screen.getByRole('button', { name: 'Import dives' }).props.accessibilityState).toEqual({ disabled: true, busy: false });
  });
});

// The ring makes its pill wider, and a wrapping row would then break where it did not at rest: in
// Czech the second export pill dropped to a line of its own on a 375 pt phone, and everything under it
// moved down 56 pt and back. The row keeps the ring's width free while nothing turns, so it breaks in
// the same place before the press and after it.
it('keeps the ring’s room free in a row whose pills can turn one, and gives it up to the ring', async () => {
  const styles = makeStyles('dark');
  const ring = 18 + flat(styles.actLabelRowInPill).gap;
  const room = async (running?: boolean) => {
    await render(
      <PillRow scheme="dark" turning={running}>
        <OutlinePill label="Export as CSV" running={running} onPress={() => {}} scheme="dark" />
      </PillRow>,
    );
    const row = screen.getByRole('button', { name: 'Export as CSV' }).parent as unknown as { props: { style: unknown } };
    const { paddingHorizontal, paddingLeft = paddingHorizontal, paddingRight = paddingHorizontal } = flat(row.props.style);
    const size = flat((screen.queryByTestId('busy-ring') as unknown as { props: { style: unknown } } | null)?.props.style).width;
    await screen.unmount();
    return { left: paddingLeft, right: paddingRight, size };
  };
  expect(await room(false)).toEqual({ left: 16, right: 16 + ring, size: undefined });
  expect(await room(true)).toEqual({ left: 16, right: 16, size: 18 });
  // A row of pills that open something or write at once holds nothing back.
  expect(await room(undefined)).toEqual({ left: 16, right: 16, size: undefined });
});
