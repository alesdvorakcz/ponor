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
import { forgetReviewReports, reviewToReport } from './reviewReports';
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

const onBlocked = jest.fn();
function Page({ place = 'Teti' }: { place?: string | null }) {
  const { open, sheets } = useReviewActions({ scheme: 'dark', place, onBlocked });
  return (
    <>
      <Pressable onPress={() => open(someonesReview())}>
        <Text>more</Text>
      </Pressable>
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
async function choose(label: string) {
  await fireEvent.press(screen.getByText('more'));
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
