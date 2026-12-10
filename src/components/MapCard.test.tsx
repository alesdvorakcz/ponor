import { render, screen } from '@testing-library/react-native';

/* eslint-disable import/no-duplicates -- the platform pair: the device's file and the browser's */
import { SHOW_ON_MAP_MARK } from '../platform/showOnMap';
import { SHOW_ON_MAP_MARK as WEB_MARK } from '../platform/showOnMap.web';
/* eslint-enable import/no-duplicates */
import { makeStyles } from '../theme/styles';
import { MapCard } from './MapCard';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

it('draws the mark the platform module says its press earns', async () => {
  await render(<MapCard styles={makeStyles('dark')} scheme="dark" coordinates="43.0000, 16.0000" onPress={() => {}} />);
  expect(SHOW_ON_MAP_MARK).toBe('page');
  expect(screen.getByTestId(`row-mark-${SHOW_ON_MAP_MARK}`, { includeHiddenElements: true })).toBeTruthy();
});

it('says ↗ on the web, where Show on map leaves Ponor', () => {
  expect(WEB_MARK).toBe('out');
});
