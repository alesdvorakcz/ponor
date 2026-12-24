import { router, Stack } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { act, renderRouter } from 'expo-router/testing-library';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { rootRouter, useRootPages, type RootPage } from './rail';
import { useLogDive } from './useLogDive';

/**
 * **The real router** (#157), as in `openTab.test.tsx`: what lies under a page, and what two quick
 * presses do to the stack, are its answers, and a mocked one would agree with anything.
 */
let pages: readonly RootPage[] = [];
/** What each page that offers a new dive was last told, by its name. */
let offered: Record<string, ReturnType<typeof useLogDive>> = {};

const place = (name: string) =>
  function Place() {
    const logDive = useLogDive();
    useEffect(() => {
      offered[name] = logDive;
    });
    return <Text>{name}</Text>;
  };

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
    </Tabs>
  ),
  '(tabs)/index': () => <Text>dives</Text>,
  '(tabs)/map': place('map'),
  'dive/new': () => <Text>form</Text>,
  'dive/[id]/edit': () => <Text>edit</Text>,
  'pick/site': () => <Text>picker</Text>,
  'site/[id]': place('site'),
  'site/[id]/map': place('site map'),
};

const names = () => pages.map(({ name }) => name);
const go = (path: string) => act(async () => router.push(path as never));
const log = (page: string, times = 1) =>
  act(async () => {
    for (let i = 0; i < times; i += 1) offered[page]?.('site', '7');
  });

beforeEach(() => {
  pages = [];
  offered = {};
});

it.each([
  ['a place’s page', '/site/7', 'site'],
  ['the map', '/map', 'map'],
])('opens a new dive from %s, once for two quick presses, and again after coming back', async (_name, start, page) => {
  await renderRouter(APP, { initialUrl: start });
  const before = names();
  await log(page, 2);
  expect(names()).toEqual([...before, 'dive/new']);
  await act(async () => router.back());
  expect(names()).toEqual(before);
  await log(page);
  expect(names()).toEqual([...before, 'dive/new']);
});

// The picker's *See its page*, and that page's *Show on map*: the diver is choosing a site for the
// dive they are writing, and a second new dive would lie over it.
it.each(['/dive/new', '/dive/3/edit'])('offers none over a dive that is being filled in: %s', async (form) => {
  await renderRouter(APP, { initialUrl: '/' });
  await go(form);
  await go('/pick/site');
  await go('/site/7');
  expect(offered.site).toBeNull();
  await go('/site/7/map');
  expect(offered['site map']).toBeNull();
});

// The button must not go from a page while the form it opened slides over it.
it('is still there on the page a form was opened from', async () => {
  await renderRouter(APP, { initialUrl: '/' });
  await go('/site/7');
  await log('site');
  expect(names()).toEqual(['(tabs)', 'site/[id]', 'dive/new']);
  expect(offered.site).not.toBeNull();
});
