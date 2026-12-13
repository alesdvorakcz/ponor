import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createElement } from 'react';
import { processColor } from 'react-native';

import { useAdminAct } from '../hooks/useAdminAct';
import { doubleTap } from '../testing/doubleTap';
import { themeFor } from '../theme/resolve';
import { ActionButton } from './ActionButton';

jest.mock('../cloud/supabase', () => ({ cloud: { configured: true, client: { fake: true } } }));

const noop = () => {};

describe('ActionButton', () => {
  it('is plain when nothing runs', async () => {
    const onPress = jest.fn();
    await render(<ActionButton kind="primary" label="Approve" onPress={onPress} busy={false} running={false} />);
    expect(screen.queryByTestId('busy-ring')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Approve'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps its word and shows the ring before it while its own act runs', async () => {
    await render(<ActionButton kind="primary" label="Approve" onPress={noop} busy running />);
    expect(screen.getByText('Approve')).toBeTruthy();
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    const button = screen.getByLabelText('Approve');
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true, busy: true }));
  });

  it('dims and takes no press while another act runs', async () => {
    const onPress = jest.fn();
    await render(<ActionButton kind="secondary" label="Reject…" onPress={onPress} busy running={false} />);
    expect(screen.queryByTestId('busy-ring')).toBeNull();
    const button = screen.getByLabelText('Reject…');
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true, busy: false }));
    expect(JSON.stringify(button.props.style)).toContain('0.35');
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a double press through useAdminAct makes one call and rings only the pressed button', async () => {
    let finish: () => void = () => {};
    const call = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    function Pane() {
      const act = useAdminAct();
      return createElement(
        'View' as never,
        null,
        createElement(ActionButton, { kind: 'primary', label: 'Approve', onPress: () => void act.run(call, 'approve'), busy: act.busy, running: act.running === 'approve' }),
        createElement(ActionButton, { kind: 'secondary', label: 'Reject…', onPress: noop, busy: act.busy, running: act.running === 'reject' }),
      );
    }
    await render(createElement(Pane));
    await doubleTap(screen.getByLabelText('Approve'));
    expect(call).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('busy-ring')).toHaveLength(1);
    await act(async () => finish());
  });

  it('dims and takes no press while it is not possible yet, and is not busy', async () => {
    const onPress = jest.fn();
    await render(<ActionButton kind="primary" label="Save site" onPress={onPress} running={false} unavailable />);
    const button = screen.getByLabelText('Save site');
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: false });
    expect(JSON.stringify(button.props.style)).toContain('0.35');
    expect(screen.queryByTestId('busy-ring')).toBeNull();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('takes no press and looks as it is while a write to the phone is out', async () => {
    const onPress = jest.fn();
    await render(<ActionButton kind="primary" label="Save dive" onPress={onPress} running={false} disabled />);
    const button = screen.getByLabelText('Save dive');
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: false });
    expect(JSON.stringify(button.props.style)).not.toContain('0.35');
    expect(screen.queryByTestId('busy-ring')).toBeNull();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  // Its own act is the one thing the screen is doing: it never waits for itself, and a caller that
  // passes `running` alone has still shut the button.
  it('stays at full ink while its own act runs, whatever else is said', async () => {
    const onPress = jest.fn();
    await render(<ActionButton kind="primary" label="Sign in" onPress={onPress} running busy unavailable />);
    expect(JSON.stringify(screen.getByLabelText('Sign in').props.style)).not.toContain('0.35');
    await screen.rerender(<ActionButton kind="primary" label="Sign in" onPress={onPress} running />);
    const button = screen.getByLabelText('Sign in');
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  // A component that is handed a theme draws its button in it, ring included.
  it('turns its ring in the theme it is handed', async () => {
    for (const scheme of ['dark', 'light'] as const) {
      await render(<ActionButton kind="primary" label="Act" onPress={noop} running scheme={scheme} />);
      const ring = screen.getByTestId('busy-ring') as unknown as { queryAll(p: (n: { type: string }) => boolean): { props: { stroke: { payload: unknown } } }[] };
      const ink = processColor(themeFor(scheme).actionFg);
      expect(ring.queryAll((n) => n.type === 'RNSVGCircle').map((n) => n.props.stroke.payload)).toEqual([ink, ink]);
      await screen.unmount();
    }
  });

  it('turns its ring in its own label’s colour', async () => {
    const strokes = () => JSON.stringify(screen.toJSON()).match(/"stroke":\{[^}]*\}/g) ?? [];
    await render(<ActionButton kind="primary" label="Act" onPress={noop} running />);
    const primary = strokes();
    await screen.rerender(<ActionButton kind="secondary" label="Act" onPress={noop} running />);
    expect(primary.length).toBeGreaterThan(0);
    expect(strokes()).not.toEqual(primary);
  });
});
