// `PlaceTopWord` opens a `ConfirmSheet` for a guest, which reads `useSafeAreaInsets()`; the package's own
// Jest mock reports zero insets (the arrangement ConfirmSheet.test.tsx records).
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { PlaceTopWord } from './PlaceTopWord';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

/**
 * **The trailing control of a place's top row** (#54, #57): *Edit* on the diver's own place that is not
 * public yet, and on a public one ⋯ — a sheet holding *Suggest a correction* (for a guest too since #55,
 * whose changes stay theirs) and *Report this site / centre* (#57), a guest's report asking them to sign in.
 */

const word = (props: Partial<React.ComponentProps<typeof PlaceTopWord>> = {}) =>
  render(
    <PlaceTopWord
      scheme="light"
      kind="site"
      id="s1"
      state="public"
      name="Blue Hole"
      region="Egypt · Sinai"
      signedIn
      {...props}
    />,
  );
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

it('a public place shows ⋯, not Suggest a correction', async () => {
  await word();
  expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Suggest a correction' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
});

it('the sheet offers Suggest a correction and Report this site, under the place’s name and region', async () => {
  await word();
  await press('More actions');
  expect(screen.getByText('Blue Hole')).toBeTruthy();
  expect(screen.getByText('Egypt · Sinai')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Suggest a correction' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Report this site' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
});

it('a centre’s sheet says Report this centre, and a place with no region draws no meta line', async () => {
  await word({ kind: 'center', id: 'c1', name: 'Ponorka', region: null });
  await press('More actions');
  expect(screen.getByRole('button', { name: 'Report this centre' })).toBeTruthy();
  expect(screen.queryByText('Egypt · Sinai')).toBeNull();
});

it('Suggest a correction opens the page, a guest’s too, and no sign-in sheet', async () => {
  await word({ signedIn: false });
  await press('More actions');
  await press('Suggest a correction');
  expect(router.push).toHaveBeenCalledWith('/site/s1/suggest');
  expect(screen.queryByText('Reports come from signed-in divers.')).toBeNull();
});

it('opens a centre’s own Suggest page', async () => {
  await word({ kind: 'center', id: 'c1' });
  await press('More actions');
  await press('Suggest a correction');
  expect(router.push).toHaveBeenCalledWith('/center/c1/suggest');
});

it('Report opens the report page signed in', async () => {
  await word();
  await press('More actions');
  await press('Report this site');
  expect(router.push).toHaveBeenCalledWith('/site/s1/report');
});

it('a centre’s Report opens its own report page', async () => {
  await word({ kind: 'center', id: 'c1' });
  await press('More actions');
  await press('Report this centre');
  expect(router.push).toHaveBeenCalledWith('/center/c1/report');
});

it('a guest’s Report opens the sign-in sheet, and Sign in goes to the account page', async () => {
  await word({ signedIn: false });
  await press('More actions');
  await press('Report this site');
  expect(router.push).not.toHaveBeenCalled();
  expect(screen.getByText('Reports come from signed-in divers.')).toBeTruthy();
  await press('Sign in or create an account');
  expect(router.push).toHaveBeenCalledWith('/account');
});

it.each(['inReview', 'onlyYours', 'notAdded'] as const)('the diver’s own place %s shows Edit, and no ⋯', async (state) => {
  await word({ state });
  expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  await press('Edit');
  expect(router.push).toHaveBeenCalledWith('/site/s1/edit');
});
