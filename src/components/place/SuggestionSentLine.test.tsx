import { act, render, screen } from '@testing-library/react-native';

import { markSuggestionSent } from '../../domain/suggestion';
import { SuggestionSentLine } from './SuggestionSentLine';

// Focus and blur by hand: the effect is captured, and the test plays the screen's focus and blur.
const mockFocus: { effect: (() => void | (() => void)) | null } = { effect: null };
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocus.effect = callback;
  },
}));

const SENT = 'Suggestion sent. Thank you — the site changes once we accept it.';

it('shows the line once focused after a send, and hides it when the diver leaves', async () => {
  markSuggestionSent('s1');
  await render(<SuggestionSentLine scheme="light" kind="site" placeId="s1" />);
  expect(screen.queryByText(SENT)).toBeNull();

  let blur: void | (() => void);
  await act(async () => {
    blur = mockFocus.effect?.();
  });
  expect(screen.getByText(SENT)).toBeTruthy();

  await act(async () => {
    if (typeof blur === 'function') blur();
  });
  expect(screen.queryByText(SENT)).toBeNull();

  // Back in view later with no new send: nothing to say.
  await act(async () => {
    mockFocus.effect?.();
  });
  expect(screen.queryByText(SENT)).toBeNull();
});
