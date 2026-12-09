import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { PlaceTopWord } from './PlaceTopWord';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

/**
 * **The trailing word of a place's top row** (#54): *Edit* on the diver's own place that is not public
 * yet, *Suggest a correction* on a public one — for a guest too since #55, whose changes stay theirs.
 */

it('a guest’s Suggest a correction opens the page, as a diver’s does, and no sheet', async () => {
  await render(<PlaceTopWord scheme="light" kind="site" id="s1" state="public" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Suggest a correction' }));
  expect(router.push).toHaveBeenCalledWith('/site/s1/suggest');
  expect(screen.queryByText('Suggestions come from signed-in divers.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sign in or create an account' })).toBeNull();
});

it('opens a centre’s own Suggest page', async () => {
  await render(<PlaceTopWord scheme="light" kind="center" id="c1" state="public" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Suggest a correction' }));
  expect(router.push).toHaveBeenCalledWith('/center/c1/suggest');
});

it.each(['inReview', 'onlyYours', 'notAdded'] as const)('a place %s opens Edit', async (state) => {
  await render(<PlaceTopWord scheme="light" kind="site" id="s1" state={state} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
  expect(router.push).toHaveBeenCalledWith('/site/s1/edit');
});
