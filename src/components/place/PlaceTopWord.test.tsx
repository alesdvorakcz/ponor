// `PlaceTopWord` opens a `ConfirmSheet` for a guest, which reads `useSafeAreaInsets()`; the package's own
// Jest mock reports zero insets (the arrangement ConfirmSheet.test.tsx records).
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { heldStyleOf } from '../../testing/pressableStyleOf';
import { PlaceTopWord } from './PlaceTopWord';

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
const finishFade = async () => {
  await act(async () => jest.requireMock('react-native/Libraries/Modal/Modal').finishDismissals());
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.requireMock('react-native/Libraries/Modal/Modal').forgetDismissals();
});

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
  await finishFade();
  expect(router.push).toHaveBeenCalledWith('/site/s1/suggest');
  expect(screen.queryByText('Reports come from signed-in divers.')).toBeNull();
});

it('opens a centre’s own Suggest page', async () => {
  await word({ kind: 'center', id: 'c1' });
  await press('More actions');
  await press('Suggest a correction');
  await finishFade();
  expect(router.push).toHaveBeenCalledWith('/center/c1/suggest');
});

it('Report opens the report page signed in', async () => {
  await word();
  await press('More actions');
  await press('Report this site');
  await finishFade();
  expect(router.push).toHaveBeenCalledWith('/site/s1/report');
});

it('a centre’s Report opens its own report page', async () => {
  await word({ kind: 'center', id: 'c1' });
  await press('More actions');
  await press('Report this centre');
  await finishFade();
  expect(router.push).toHaveBeenCalledWith('/center/c1/report');
});

it('a guest’s Report opens the sign-in sheet, and Sign in goes to the account page', async () => {
  await word({ signedIn: false });
  await press('More actions');
  await press('Report this site');
  await finishFade();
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

describe('what a row leads to waits for the sheet to have gone', () => {
  it('on iOS a guest’s sign-in sheet opens only after the sheet’s onDismiss', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await word({ signedIn: false });
    await press('More actions');
    await press('Report this site');
    expect(screen.queryByText('Reports come from signed-in divers.')).toBeNull();
    await finishFade();
    expect(screen.getByText('Reports come from signed-in divers.')).toBeTruthy();
  });

  it('on iOS a push also waits for the fade', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await word();
    await press('More actions');
    await press('Suggest a correction');
    expect(router.push).not.toHaveBeenCalled();
    await finishFade();
    expect(router.push).toHaveBeenCalledWith('/site/s1/suggest');
  });

  it('elsewhere nothing waits: Android reports no dismissal, so a guest’s sheet opens at once', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await word({ signedIn: false });
    await press('More actions');
    await press('Report this site');
    expect(screen.getByText('Reports come from signed-in divers.')).toBeTruthy();
  });

  it('elsewhere a push goes at once', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await word();
    await press('More actions');
    await press('Report this site');
    expect(router.push).toHaveBeenCalledWith('/site/s1/report');
  });
});

// #5: both are header controls, so held they dim — *Edit* a word, ⋯ a bare glyph.
it('dims a held Edit and a held ⋯', async () => {
  await word({ state: 'onlyYours' });
  expect(heldStyleOf(screen.getByRole('button', { name: 'Edit' })).opacity).toBe(0.7);
  await screen.rerender(
    <PlaceTopWord scheme="light" kind="site" id="s1" state="public" name="Blue Hole" region={null} signedIn />,
  );
  expect(heldStyleOf(screen.getByRole('button', { name: 'More actions' })).opacity).toBe(0.7);
});
