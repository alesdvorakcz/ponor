import { fireEvent, render, screen } from '@testing-library/react-native';

import { en } from '../../i18n/en';
import { PlaceStateCard } from './PlaceStateCard';

const share = en.translation.placeState.share;

async function card(over: Partial<React.ComponentProps<typeof PlaceStateCard>> = {}) {
  const onShare = jest.fn();
  await render(
    <PlaceStateCard
      scheme="dark"
      kind="site"
      state="onlyYours"
      hasPosition
      rejectionNote={null}
      onShare={onShare}
      {...over}
    />,
  );
  return { onShare };
}

it('says In review and offers nothing to press', async () => {
  await card({ state: 'inReview' });
  expect(screen.getByText('In review')).toBeTruthy();
  expect(screen.getByText(en.translation.placeState.text.site.inReview)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('words a centre in its own sentence', async () => {
  await card({ kind: 'center', state: 'inReview' });
  expect(screen.getByText(en.translation.placeState.text.center.inReview)).toBeTruthy();
});

it('says Only yours with Share, which asks to share', async () => {
  const { onShare } = await card();
  expect(screen.getByText('Only yours')).toBeTruthy();
  expect(screen.getByText(en.translation.placeState.text.site.onlyYours)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: share }));
  expect(onShare).toHaveBeenCalledTimes(1);
});

it('keeps Share quiet without a position and says what it waits for in its own words', async () => {
  const { onShare } = await card({ hasPosition: false, kind: 'center' });
  const button = screen.getByRole('button', { name: share });
  expect(button.props.accessibilityState?.disabled).toBe(true);
  await fireEvent.press(button);
  expect(onShare).not.toHaveBeenCalled();
  expect(screen.getByText(en.translation.placeState.shareNeedsPosition.center)).toBeTruthy();
});

it('says nothing about a position while Share is live', async () => {
  await card();
  expect(screen.queryByText(en.translation.placeState.shareNeedsPosition.site)).toBeNull();
});

it('says Not added with no button, and our note only when there is one', async () => {
  await card({ state: 'notAdded' });
  expect(screen.getByText('Not added to the community')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(en.translation.placeState.ourNote)).toBeNull();
});

it('shows the note as written under its label', async () => {
  await card({ state: 'notAdded', rejectionNote: 'No water at this position.' });
  expect(screen.getByText(en.translation.placeState.ourNote)).toBeTruthy();
  expect(screen.getByText('No water at this position.')).toBeTruthy();
});

it('shows no note on a state that was not declined', async () => {
  await card({ state: 'onlyYours', rejectionNote: 'stale' });
  expect(screen.queryByText('stale')).toBeNull();
});
