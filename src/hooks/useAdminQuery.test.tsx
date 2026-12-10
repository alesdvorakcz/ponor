import { act, renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';

import { AdminCallError } from '../cloud/admin';
import { AdminGateContext } from './adminGate';
import { useAdminQuery } from './useAdminQuery';

jest.mock('../cloud/supabase', () => ({ cloud: { configured: true, client: { fake: true } } }));

const refused = (code: string) => new AdminCallError('admin_x', { code });

function withGate(gate: jest.Mock) {
  const Wrapper = ({ children }: { children: ReactNode }) =>
    createElement(AdminGateContext.Provider, { value: gate }, children);
  return Wrapper;
}

describe('useAdminQuery', () => {
  it('loads and says ready', async () => {
    const { result } = await renderHook(() => useAdminQuery(async () => 7, []));
    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(result.current.data).toBe(7);
  });

  it('drops to the gate when a read is refused 42501, and again for 28000', async () => {
    const gate = jest.fn();
    const first = await renderHook(() => useAdminQuery(() => Promise.reject(refused('42501')), []), { wrapper: withGate(gate) });
    await waitFor(() => expect(first.result.current.refusal).toBe('notAdmin'));
    expect(gate).toHaveBeenCalledWith('notAdmin');
    const second = await renderHook(() => useAdminQuery(() => Promise.reject(refused('28000')), []), { wrapper: withGate(gate) });
    await waitFor(() => expect(second.result.current.refusal).toBe('signedOut'));
    expect(gate).toHaveBeenCalledWith('signedOut');
  });

  it('says gone for P0002 and tells the gate nothing', async () => {
    const gate = jest.fn();
    const { result } = await renderHook(() => useAdminQuery(() => Promise.reject(refused('P0002')), []), { wrapper: withGate(gate) });
    await waitFor(() => expect(result.current.state).toBe('failed'));
    expect(result.current.refusal).toBe('gone');
    expect(gate).not.toHaveBeenCalled();
  });

  it('drops the answer of a read that was overtaken', async () => {
    const resolvers: Record<string, (value: string) => void> = {};
    const load = (key: string) => () => new Promise<string>((resolve) => (resolvers[key] = resolve));
    const { result, rerender } = await renderHook(({ key }: { key: string }) => useAdminQuery(load(key), [key]), {
      initialProps: { key: 'a' },
    });
    await rerender({ key: 'b' });
    await act(async () => resolvers.b!('B'));
    await act(async () => resolvers.a!('A'));
    expect(result.current.data).toBe('B');
  });

  it('keeps its data while a reload loads, and clears it when the deps change', async () => {
    let finish: (value: number) => void = () => {};
    let calls = 0;
    const load = jest.fn(() => {
      calls += 1;
      return calls === 1 ? Promise.resolve(1) : new Promise<number>((resolve) => (finish = resolve));
    });
    const { result, rerender } = await renderHook(({ dep }: { dep: number }) => useAdminQuery(load, [dep]), {
      initialProps: { dep: 0 },
    });
    await waitFor(() => expect(result.current.data).toBe(1));
    await act(async () => result.current.reload());
    expect(result.current.state).toBe('loading');
    expect(result.current.data).toBe(1);
    await act(async () => finish(2));
    expect(result.current.data).toBe(2);
    await rerender({ dep: 1 });
    expect(result.current.data).toBeNull();
    await act(async () => finish(3));
  });
});
