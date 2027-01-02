import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { blockDiver } from '../../cloud/reviews';
import { reviewsChanged } from '../../cloud/reviewsChanged';
import { useAuthSession } from '../../cloud/useAuthSession';
import { notify } from '../../platform/notify';
import { doubleTap } from '../../testing/doubleTap';
import { someonesReview } from '../../testing/reviewFixtures';
import { forgetReviewReports, reviewToReport } from '../../cloud/reviewReports';
import { useReviewActions } from './useReviewActions';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
/**
 * **The sheet's `Modal`, as iOS runs it** (the dive detail's suite has the same): the preset's mock
 * drops a modal the moment `visible` turns false, while on a device iOS fades it out first and only
 * then calls `onDismiss` — and what the sheet leads to must not open before that. This mock holds
 * each `onDismiss` back until a test says the fade is over (`finishDismissals`).
 */
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { createElement, useEffect, useRef } = jest.requireActual('react');
  const pending: (() => void)[] = [];
  function Modal(props: { visible?: boolean; onDismiss?: () => void; children?: unknown }) {
    const shown = useRef(props.visible !== false);
    useEffect(() => {
      if (shown.current && props.visible === false && props.onDismiss) pending.push(props.onDismiss);
      shown.current = props.visible !== false;
    });
    return props.visible === false ? null : createElement('Modal', props, props.children);
  }
  return {
    __esModule: true,
    default: Modal,
    finishDismissals: () => pending.splice(0).forEach((onDismiss) => onDismiss()),
    forgetDismissals: () => pending.splice(0),
  };
});
jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: { name: 'client' } } }));
jest.mock('../../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../../cloud/reviews', () => ({ ...jest.requireActual('../../cloud/reviews'), blockDiver: jest.fn() }));
jest.mock('../../cloud/reviewsChanged', () => ({ reviewsChanged: jest.fn() }));
jest.mock('../../platform/notify', () => ({ notify: jest.fn() }));
// The real sheet, with what it was last handed kept: on a device it is still drawn while it fades.
const mockHanded: { line: string; visible: boolean }[] = [];
jest.mock('../ConfirmSheet', () => {
  const actual = jest.requireActual('../ConfirmSheet');
  const { createElement } = jest.requireActual('react');
  return { ConfirmSheet: (props: { line: string; visible: boolean }) => (mockHanded.push(props), createElement(actual.ConfirmSheet, props)) };
});
const lastLine = () => mockHanded[mockHanded.length - 1]?.line;

const onBlocked = jest.fn();
function Page({ place = 'Teti', second }: { place?: string | null; second?: ReturnType<typeof someonesReview> }) {
  const { open, sheets } = useReviewActions({ scheme: 'dark', place, onBlocked });
  return (
    <>
      <Pressable onPress={() => open(someonesReview())}>
        <Text>more</Text>
      </Pressable>
      {second !== undefined && (
        <Pressable onPress={() => open(second)}>
          <Text>more of the second</Text>
        </Pressable>
      )}
      {sheets}
    </>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.requireMock('react-native/Libraries/Modal/Modal').forgetDismissals();
  forgetReviewReports();
  (useAuthSession as jest.Mock).mockReturnValue({ session: { user: { id: 'me' } }, resolved: true });
  (blockDiver as jest.Mock).mockResolvedValue(undefined);
});
afterEach(cleanup);

/** On iOS what a row leads to waits for the sheet to have gone; a test says so itself. */
async function choose(label: string, more = 'more') {
  await fireEvent.press(screen.getByText(more));
  await fireEvent.press(screen.getByRole('button', { name: label }));
  await act(async () => jest.requireMock('react-native/Libraries/Modal/Modal').finishDismissals());
}

describe('⋯ on a review', () => {
  it('opens the report’s page, which then knows whose review it is and where', async () => {
    await render(<Page />);
    await choose('Report this review');
    expect(router.push).toHaveBeenCalledWith('/review/r1/report');
    expect(reviewToReport('r1')).toEqual({ id: 'r1', who: 'Luca', at: '@luca_blu', place: 'Teti' });
  });

  it('asks before it blocks, blocks once, and tells every page', async () => {
    await render(<Page />);
    await choose('Block this diver');
    expect(blockDiver).not.toHaveBeenCalled();
    expect(screen.getByText('You won’t see what Luca writes any more. They aren’t told.')).toBeTruthy();
    await doubleTap(screen.getByRole('button', { name: 'Block this diver' }));
    await waitFor(() => expect(reviewsChanged).toHaveBeenCalledTimes(1));
    expect(blockDiver).toHaveBeenCalledTimes(1);
    expect(blockDiver).toHaveBeenCalledWith({ name: 'client' }, 'r1');
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('blocks a second diver while the first is on its way', async () => {
    let first: () => void = () => undefined;
    (blockDiver as jest.Mock).mockReturnValueOnce(new Promise<void>((resolve) => (first = resolve)));
    await render(<Page second={someonesReview({ id: 'r2', name: 'Marek H.' })} />);
    await choose('Block this diver');
    await fireEvent.press(screen.getByRole('button', { name: 'Block this diver' }));
    await choose('Block this diver', 'more of the second');
    await fireEvent.press(screen.getByRole('button', { name: 'Block this diver' }));
    expect((blockDiver as jest.Mock).mock.calls.map(([, id]) => id)).toEqual(['r1', 'r2']);
    await act(async () => first());
    await waitFor(() => expect(reviewsChanged).toHaveBeenCalledTimes(2));
  });

  it('tells the pages but leaves nothing when the answer comes after the page has gone', async () => {
    let answer: () => void = () => undefined;
    (blockDiver as jest.Mock).mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    await render(<Page />);
    await choose('Block this diver');
    await fireEvent.press(screen.getByRole('button', { name: 'Block this diver' }));
    await cleanup();
    await act(async () => answer());
    expect(reviewsChanged).toHaveBeenCalledTimes(1);
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it('keeps the question’s words while the sheet fades', async () => {
    await render(<Page />);
    await choose('Block this diver');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockHanded[mockHanded.length - 1]?.visible).toBe(false);
    expect(lastLine()).toBe('You won’t see what Luca writes any more. They aren’t told.');
  });

  it('says so when the block did not reach the server, and changes nothing', async () => {
    (blockDiver as jest.Mock).mockRejectedValue(new Error('offline'));
    await render(<Page />);
    await choose('Block this diver');
    await fireEvent.press(screen.getByRole('button', { name: 'Block this diver' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ body: 'The diver isn’t blocked: the server couldn’t be reached.' })));
    expect(reviewsChanged).not.toHaveBeenCalled();
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it.each([
    ['Report this review', 'Reports come from signed-in divers.'],
    ['Block this diver', 'Blocking a diver needs an account.'],
  ])('offers a guest the account for %s', async (label, line) => {
    (useAuthSession as jest.Mock).mockReturnValue({ session: null, resolved: true });
    await render(<Page />);
    await choose(label);
    expect(screen.getByText(line)).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(blockDiver).not.toHaveBeenCalled();
  });

  it('only blocks on a diver’s own page', async () => {
    await render(<Page place={null} />);
    await fireEvent.press(screen.getByText('more'));
    expect(screen.queryByRole('button', { name: 'Report this review' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Block this diver' })).toBeTruthy();
  });
});
