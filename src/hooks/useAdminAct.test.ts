import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createElement } from 'react';
import { Pressable, Text } from 'react-native';

import { AdminCallError } from '../cloud/admin';
import { doubleTap } from '../testing/doubleTap';
import { useAdminAct } from './useAdminAct';
import { AdminGateContext } from './adminGate';

jest.mock('../cloud/supabase', () => ({ cloud: { configured: true, client: { fake: true } } }));

function Probe({ call }: { call: () => Promise<unknown> }) {
  const { run, busy, running, refusal } = useAdminAct();
  return createElement(
    Pressable,
    { accessibilityLabel: 'go', onPress: () => void run(call, 'approve') },
    createElement(Text, null, `${busy ? 'busy' : 'idle'}:${refusal ?? 'none'}:${running ?? 'nothing'}`),
  );
}

describe('useAdminAct', () => {
  it('runs one act at a time', async () => {
    let finish: () => void = () => {};
    const call = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const t = await render(createElement(Probe, { call }));
    await doubleTap(screen.getByLabelText('go'));
    expect(call).toHaveBeenCalledTimes(1);
    expect(t.root).toBeTruthy();
    await act(async () => finish());
    expect(screen.getByText('idle:none:nothing')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('go'));
    expect(call).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it('says which act is on its way, and nothing once it is over or refused', async () => {
    let finish: () => void = () => {};
    const call = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    await render(createElement(Probe, { call }));
    await fireEvent.press(screen.getByLabelText('go'));
    expect(screen.getByText('busy:none:approve')).toBeTruthy();
    await act(async () => finish());
    expect(screen.getByText('idle:none:nothing')).toBeTruthy();
  });

  it('keeps the refusal of a failed act', async () => {
    const call = jest.fn(() => Promise.reject(new AdminCallError('admin_x', { code: '55000' })));
    await render(createElement(Probe, { call }));
    await fireEvent.press(screen.getByLabelText('go'));
    expect(screen.getByText('idle:changed:nothing')).toBeTruthy();
  });

  it('tells the gate when the session may not be here any more', async () => {
    const gate = jest.fn();
    const call = jest.fn(() => Promise.reject(new AdminCallError('admin_x', { code: '42501' })));
    await render(createElement(AdminGateContext.Provider, { value: gate }, createElement(Probe, { call })));
    await fireEvent.press(screen.getByLabelText('go'));
    expect(gate).toHaveBeenCalledWith('notAdmin');
  });
});
