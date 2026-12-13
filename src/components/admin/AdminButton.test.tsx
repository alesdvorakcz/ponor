import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createElement } from 'react';

import { useAdminAct } from '../../hooks/useAdminAct';
import { doubleTap } from '../../testing/doubleTap';
import { AdminButton } from './AdminButton';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: { fake: true } } }));

const noop = () => {};

describe('AdminButton', () => {
  it('is plain when nothing runs', async () => {
    const onPress = jest.fn();
    await render(<AdminButton kind="primary" label="Approve" onPress={onPress} busy={false} running={false} />);
    expect(screen.queryByTestId('busy-ring')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Approve'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps its word and shows the ring before it while its own act runs', async () => {
    await render(<AdminButton kind="primary" label="Approve" onPress={noop} busy running />);
    expect(screen.getByText('Approve')).toBeTruthy();
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    const button = screen.getByLabelText('Approve');
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true, busy: true }));
  });

  it('dims and takes no press while another act runs', async () => {
    const onPress = jest.fn();
    await render(<AdminButton kind="secondary" label="Reject…" onPress={onPress} busy running={false} />);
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
        createElement(AdminButton, { kind: 'primary', label: 'Approve', onPress: () => void act.run(call, 'approve'), busy: act.busy, running: act.running === 'approve' }),
        createElement(AdminButton, { kind: 'secondary', label: 'Reject…', onPress: noop, busy: act.busy, running: act.running === 'reject' }),
      );
    }
    await render(createElement(Pane));
    await doubleTap(screen.getByLabelText('Approve'));
    expect(call).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('busy-ring')).toHaveLength(1);
    await act(async () => finish());
  });
});
