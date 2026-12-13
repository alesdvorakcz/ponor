import { router, Stack, usePreventRemove } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { act, renderRouter } from 'expo-router/testing-library';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { goToLogbook, openTab, rootRouter, useRootPages, type RootPage } from './rail';
import { onTabAgain } from './tabAgain';

/**
 * **The real router, because the router is what these are about** (#143). `navigate` from a pushed
 * page puts a second set of tabs on top of it, `dismissTo` between two tabs does nothing, and with
 * no tabs underneath `dismissTo` replaces the top page alone: all three were found by running it,
 * and a mocked `router` would have agreed with each of them.
 */
let pages: readonly RootPage[] = [];
const asked = jest.fn();
let confirm: () => void = () => {};

/** The dive form's guard, as `useDiscardGuard` sets it: asks on every way out, and lets go when told. */
function Form() {
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(!leaving, ({ repeat }) => {
    asked();
    confirm = () => {
      setLeaving(true);
      repeat();
    };
  });
  return <Text>form</Text>;
}

function Root() {
  const now = useRootPages();
  useEffect(() => {
    pages = now;
  });
  return <Stack screenOptions={{ headerShown: false }} UNSTABLE_router={rootRouter} />;
}

const APP = {
  _layout: Root,
  '(tabs)/_layout': () => (
    <Tabs>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="map" />
      <Tabs.Screen name="stats" />
      <Tabs.Screen name="settings" />
    </Tabs>
  ),
  '(tabs)/index': () => <Text>dives</Text>,
  '(tabs)/map': () => <Text>map</Text>,
  '(tabs)/stats': () => <Text>stats</Text>,
  '(tabs)/settings': () => <Text>settings</Text>,
  'dive/new': Form,
  'pick/site': () => <Text>picker</Text>,
  'site/[id]': () => <Text>site</Text>,
};

const names = () => pages.map(({ name }) => name);
const open = () => {
  const { state } = pages.find(({ name }) => name === '(tabs)') ?? {};
  return state?.routes[state.index ?? 0]?.name;
};
const go = (path: '/dive/new' | '/pick/site' | '/site/7') => act(async () => router.push(path as never));
const press = (tab: Parameters<typeof openTab>[0]) => act(async () => openTab(tab, pages));

beforeEach(() => {
  asked.mockClear();
  confirm = () => {};
});

describe.each([
  ['with the tabs underneath', '/'],
  ['after a reload, with no tabs underneath', '/site/7'],
])('a press on a tab, %s', (_name, start) => {
  it('lands on the tab and leaves no page behind', async () => {
    await renderRouter(APP, { initialUrl: start });
    await go('/site/7');
    await press('stats');
    expect(names()).toEqual(['(tabs)']);
    expect(open()).toBe('stats');
  });

  it('asks a half-written dive once, under an open picker too, and stays when refused', async () => {
    await renderRouter(APP, { initialUrl: start });
    await go('/dive/new');
    await go('/pick/site');
    const before = names();
    await press('stats');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(before);
  });

  it('goes once the question is answered, to the tab that was pressed', async () => {
    await renderRouter(APP, { initialUrl: start });
    await go('/dive/new');
    await go('/pick/site');
    await press('settings');
    await act(async () => confirm());
    expect(asked).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(['(tabs)']);
    expect(open()).toBe('settings');
  });
});

// The form itself reloaded: the guarded page is the only one there is.
it('asks when the half-written dive is the first page there is', async () => {
  await renderRouter(APP, { initialUrl: '/dive/new' });
  await go('/pick/site');
  await press('map');
  expect(asked).toHaveBeenCalledTimes(1);
  expect(names()).toEqual(['dive/new', 'pick/site']);
  await act(async () => confirm());
  expect(names()).toEqual(['(tabs)']);
  expect(open()).toBe('map');
});

it('switches between the tabs without opening a page', async () => {
  await renderRouter(APP, { initialUrl: '/' });
  expect(open()).toBe('index');
  await press('map');
  expect(open()).toBe('map');
  await press('index');
  expect(open()).toBe('index');
  expect(names()).toEqual(['(tabs)']);
});

// With nothing over the tabs there is no page to drop, and only the tab itself knows whether it has
// anything open (the Dives list does, under a dive that stayed on screen).
it('tells the tab that is open when it is pressed again, and no other', async () => {
  const again = jest.fn();
  const stop = onTabAgain(again);
  await renderRouter(APP, { initialUrl: '/' });
  await press('map');
  expect(again).not.toHaveBeenCalled();
  await press('map');
  expect(again.mock.calls).toEqual([['map']]);
  // A page over the tabs is dropped, and that is the whole of it.
  await go('/site/7');
  await press('map');
  expect(again).toHaveBeenCalledTimes(1);
  stop();
  await press('map');
  expect(again).toHaveBeenCalledTimes(1);
});

it('returns to the first page of the tab that is open', async () => {
  await renderRouter(APP, { initialUrl: '/map' });
  await go('/site/7');
  await press('map');
  expect(names()).toEqual(['(tabs)']);
  expect(open()).toBe('map');
});

// *Back to your logbook* in the admin area (#56). `replace` left the Settings tab it was opened from
// under a second set of tabs, and the rail went on marking Settings (found in review).
it('comes back from the admin area to one set of tabs, on Dives', async () => {
  await renderRouter({ ...APP, admin: () => <Text>admin</Text> }, { initialUrl: '/settings' });
  await act(async () => router.push('/admin' as never));
  await act(async () => goToLogbook());
  expect(names()).toEqual(['(tabs)']);
  expect(open()).toBe('index');
});
