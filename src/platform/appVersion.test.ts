import Constants from 'expo-constants';

import { version } from '../../package.json';
import { appVersion } from './appVersion';

jest.mock('expo-constants', () => ({ __esModule: true, default: {} }));

const constants = Constants as unknown as { expoConfig?: unknown; platform?: unknown };
const commit = '0123456789abcdef0123456789abcdef01234567';

afterEach(() => {
  delete process.env.EXPO_PUBLIC_BUILD;
});

it('an iPhone names the build by the binary’s number, whatever the environment it was built in', () => {
  process.env.EXPO_PUBLIC_BUILD = commit;
  Object.assign(constants, { expoConfig: { version: '1.2.0' }, platform: { ios: { buildNumber: '18' } } });
  expect(appVersion()).toBe('1.2.0 (18)');
});

it('a browser names it by the commit it was published from', () => {
  Object.assign(constants, { expoConfig: { version: '1.2.0' }, platform: { web: {} } });
  process.env.EXPO_PUBLIC_BUILD = commit;
  expect(appVersion()).toBe('1.2.0 (0123456)');
});

it.each([[{ web: {} }], [{ android: {} }], [undefined]])('where the build is not known, the version stands alone', (platform) => {
  Object.assign(constants, { expoConfig: { version: '1.2.0' }, platform });
  expect(appVersion()).toBe('1.2.0');
});

// One number to change (DESIGN.md §9), so the phone's version cannot stay behind package.json's.
it('the app’s version is package.json’s', () => {
  const config = jest.requireActual<{ default: { version: string } }>('../../app.config').default;
  expect(config.version).toBe(version);
});
