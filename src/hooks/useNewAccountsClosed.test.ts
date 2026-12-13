import { act, renderHook } from '@testing-library/react-native';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AuthMode } from '../cloud/auth';
import { mailLimitReached } from '../cloud/mailLimit';
import { useForegroundReturn } from './useForegroundReturn';
import { useNewAccountsClosed } from './useNewAccountsClosed';

/**
 * **When *New account* shows a card in place of its form** (#14). The question itself has its own
 * suite (`cloud/mailLimit.test.ts`), and so has the return to the foreground; here both are put in
 * the test's hands, so that the order answers arrive in is the test's to choose.
 */
jest.mock('../cloud/mailLimit', () => ({ mailLimitReached: jest.fn() }));
jest.mock('./useForegroundReturn', () => ({ useForegroundReturn: jest.fn() }));

const ask = mailLimitReached as unknown as jest.Mock;
const CLIENT = { itIsTheFakeClient: true } as unknown as SupabaseClient;

/** One answer per question, in the order the questions were asked, given when the test says. */
let answers: ((answer: boolean | null) => void)[];
beforeEach(() => {
  answers = [];
  ask.mockReset();
  ask.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  (useForegroundReturn as unknown as jest.Mock).mockReset();
});

interface Props {
  client: SupabaseClient | null;
  guest: boolean;
  mode: AuthMode;
  rowsEmpty: boolean;
}
const OPENED: Props = { client: CLIENT, guest: true, mode: 'signIn', rowsEmpty: true };

async function open(props: Partial<Props> = {}) {
  let current = { ...OPENED, ...props };
  const hook = await renderHook((p: Props) => useNewAccountsClosed(p), { initialProps: current });
  return {
    closed: () => hook.result.current,
    set: async (next: Partial<Props>) => {
      current = { ...current, ...next };
      await hook.rerender(current);
    },
    answer: (question: number, answer: boolean | null) => act(async () => answers[question]?.(answer)),
    comeBack: () =>
      act(async () => {
        const calls = (useForegroundReturn as unknown as jest.Mock).mock.calls;
        (calls[calls.length - 1]?.[0] as () => void)();
      }),
    unmount: hook.unmount,
  };
}

it('asks as the screen opens, so the answer is there when New account is', async () => {
  const screen = await open();
  expect(ask.mock.calls).toEqual([[CLIENT, 'confirm']]);
  await screen.answer(0, true);
  expect(screen.closed()).toBe(false); // signing in needs no mail
  await screen.set({ mode: 'signUp' });
  expect(screen.closed()).toBe(true);
});

it('asks again on every switch to New account, and not on the way back', async () => {
  const screen = await open();
  await screen.set({ mode: 'signUp' });
  expect(ask).toHaveBeenCalledTimes(2);
  await screen.set({ mode: 'signIn' });
  expect(ask).toHaveBeenCalledTimes(2);
  await screen.set({ mode: 'signUp' });
  expect(ask).toHaveBeenCalledTimes(3);
});

it('puts the card in place of an empty form when the answer comes late', async () => {
  const screen = await open();
  await screen.set({ mode: 'signUp' });
  expect(screen.closed()).toBe(false);
  await screen.answer(1, true);
  expect(screen.closed()).toBe(true);
});

it('keeps the form when the answer is not known', async () => {
  const screen = await open();
  await screen.set({ mode: 'signUp' });
  await screen.answer(1, null);
  expect(screen.closed()).toBe(false);
});

it('never takes a form with something typed in it', async () => {
  const screen = await open();
  await screen.set({ mode: 'signUp' });
  await screen.set({ rowsEmpty: false });
  await screen.answer(1, true);
  expect(screen.closed()).toBe(false);
  // Nor once it has been emptied again: the answer that would close it has been and gone.
  await screen.set({ rowsEmpty: true });
  expect(screen.closed()).toBe(false);
  // Left and opened again, it is a form nobody has typed in here.
  await screen.set({ mode: 'signIn' });
  await screen.set({ mode: 'signUp' });
  expect(screen.closed()).toBe(true);
});

it('shows the card over an address that was typed on Sign in', async () => {
  const screen = await open({ rowsEmpty: false });
  await screen.answer(0, true);
  await screen.set({ mode: 'signUp' });
  expect(screen.closed()).toBe(true);
  // The switch asked once more; the same answer, with the card already up, takes nothing away.
  await screen.answer(1, true);
  expect(screen.closed()).toBe(true);
});

it('asks again on the way back to the app: a yes keeps the card, a no brings the form back', async () => {
  const screen = await open();
  await screen.answer(0, true);
  await screen.set({ mode: 'signUp' });
  await screen.answer(1, true);

  await screen.comeBack();
  expect(ask).toHaveBeenCalledTimes(3);
  await screen.answer(2, true);
  expect(screen.closed()).toBe(true);

  // Without a signal nothing is known, and a form that cannot work is not put back.
  await screen.comeBack();
  await screen.answer(3, null);
  expect(screen.closed()).toBe(true);

  await screen.comeBack();
  await screen.answer(4, false);
  expect(screen.closed()).toBe(false);
});

it('believes the last question asked, whichever answer comes first', async () => {
  const screen = await open();
  await screen.set({ mode: 'signUp' });
  await screen.answer(1, false);
  await screen.answer(0, true);
  expect(screen.closed()).toBe(false);
});

it('asks nothing for a diver who is signed in, or in a build with no backend', async () => {
  const signedIn = await open({ guest: false });
  await signedIn.comeBack();
  expect(ask).not.toHaveBeenCalled();
  // Signing out on this screen makes a guest of them.
  await signedIn.set({ guest: true });
  expect(ask).toHaveBeenCalledTimes(1);

  ask.mockClear();
  const noBackend = await open({ client: null });
  await noBackend.set({ mode: 'signUp' });
  await noBackend.comeBack();
  expect(ask).not.toHaveBeenCalled();
});

it('lets an answer fall when the screen has gone', async () => {
  const screen = await open();
  await screen.unmount();
  await expect(screen.answer(0, true)).resolves.toBeUndefined();
});
