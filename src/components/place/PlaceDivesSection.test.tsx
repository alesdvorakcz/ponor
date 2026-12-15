// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason every screen suite in this repo records.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { dive } from '../../domain/diveFixture';
import { type Dive } from '../../domain/types';
import { setActiveLanguage, t } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { PlaceDivesSection } from './PlaceDivesSection';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

/**
 * **A place's own dives on its page** (#93 strip 10, and since #166 a centre's page too): the two
 * latest, newest first, and from the third on a row to the page of them all. One drawing for both
 * kinds of place, so a site's page and a centre's cannot drift apart.
 */

const styles = makeStyles('dark');
const log = (n: number): Dive[] =>
  Array.from({ length: n }, (_, i) => dive({ id: `d${i}`, date: `2026-05-${String(18 - i).padStart(2, '0')}`, siteName: `Site ${i}` } as never));

const show = (dives: Dive[]) =>
  render(
    <PlaceDivesSection
      dives={dives}
      numbers={new Map(dives.map((d, i) => [d.id, 100 - i]))}
      shapes={new Map()}
      scheme="dark"
      units="metric"
      styles={styles}
      title={t('site.yourDivesHereCount', { count: dives.length })}
      allLabel={t('site.allDivesHere', { count: dives.length })}
      allHref="/site/s1/dives"
    />,
  );

beforeEach(() => {
  setActiveLanguage('en');
  jest.clearAllMocks();
});
afterEach(cleanup);

it('draws nothing for a place with no dives', async () => {
  const r = await show([]);
  expect(r.toJSON()).toBeNull();
});

it('shows two dives and no row to all of them', async () => {
  const r = await show(log(2));
  expect(r.getByText('Your dives here · 2')).toBeTruthy();
  expect(r.getByText('Site 0')).toBeTruthy();
  expect(r.getByText('Site 1')).toBeTruthy();
  expect(r.queryByText('All 2 dives here')).toBeNull();
});

it('shows the two latest of three, and a row that opens all of them', async () => {
  const r = await show(log(3));
  expect(r.getByText('Site 0')).toBeTruthy();
  expect(r.getByText('Site 1')).toBeTruthy();
  expect(r.queryByText('Site 2')).toBeNull();
  await fireEvent.press(r.getByText('All 3 dives here'));
  expect(router.push).toHaveBeenCalledWith('/site/s1/dives');
});

// #169: the dives stand against each other, each on its own hairline, on a site's page and a centre's.
it('puts no gap between the dives', async () => {
  const r = await show(log(3));
  const style = StyleSheet.flatten(r.root?.props.style) as Record<string, unknown> | undefined;
  expect(style?.gap).toBeUndefined();
  expect(style?.rowGap).toBeUndefined();
});

it('opens a dive from its row', async () => {
  const r = await show(log(3));
  await fireEvent.press(r.getByText('Site 1'));
  expect(router.push).toHaveBeenCalledWith('/dive/d1');
});
