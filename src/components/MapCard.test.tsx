import { render, screen } from '@testing-library/react-native';

import { SHOW_ON_MAP_MARK } from '../platform/showOnMap';
import { makeStyles } from '../theme/styles';
import { MapCard } from './MapCard';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

it('draws the mark the platform module says its press earns', async () => {
  await render(<MapCard styles={makeStyles('dark')} scheme="dark" coordinates="43.0000, 16.0000" onPress={() => {}} />);
  expect(SHOW_ON_MAP_MARK).toBe('page');
  expect(screen.getByTestId(`row-mark-${SHOW_ON_MAP_MARK}`, { includeHiddenElements: true })).toBeTruthy();
});
