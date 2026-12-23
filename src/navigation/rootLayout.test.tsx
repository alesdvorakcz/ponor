import { render, screen } from '@testing-library/react-native';

import RootLayout from '../app/_layout';
import { useMigrations } from '../db/client';
import { OlderThanLogbook } from '../db/olderThanLogbook';
import { t } from '../i18n';

/**
 * **What the app's root shows when the logbook does not open.** The file under test is a route, so its
 * test stands here: Expo Router would take a file beside it for a page of the app.
 */
jest.mock('../db/client', () => ({
  db: {},
  useMigrations: jest.fn(),
  useOpenElsewhere: () => false,
}));

it('says that a newer version has the logbook, in a page older than it (#142)', async () => {
  jest.mocked(useMigrations).mockReturnValue({ success: false, error: new OlderThanLogbook() });
  await render(<RootLayout />);
  expect(screen.getByText(t('unreadable.newerVersion'))).toBeOnTheScreen();
});

it('hides no other failure behind that sentence', async () => {
  jest.mocked(useMigrations).mockReturnValue({ success: false, error: new Error('a migration failed') });
  const said = jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(async () => render(<RootLayout />)).rejects.toThrow('a migration failed');
  said.mockRestore();
});
