import type { ExpoConfig } from 'expo/config';

import { webBase } from './webBase';

/**
 * **Only the web export stands in a folder** (#229). What the folder is reaches the app through the
 * config, and one config makes every build, so a phone's must not be given it.
 */
function config(base?: string): ExpoConfig {
  if (base === undefined) delete process.env.PONOR_WEB_BASE;
  else process.env.PONOR_WEB_BASE = base;
  let made: ExpoConfig | undefined;
  jest.isolateModules(() => {
    made = jest.requireActual<{ default: ExpoConfig }>('../../app.config').default;
  });
  return made!;
}

afterEach(() => {
  delete process.env.PONOR_WEB_BASE;
  delete process.env.EXPO_BASE_URL;
});

it('gives the folder to the web export, which says it, and changes nothing else', () => {
  const phone = config();
  expect(phone.experiments).toEqual({ typedRoutes: true });
  expect(config('/app')).toEqual({ ...phone, experiments: { typedRoutes: true, baseUrl: '/app' } });
});

it('is the folder the page was built for, and none in development', () => {
  expect(webBase()).toBe('');
  process.env.EXPO_BASE_URL = '/app';
  expect(webBase()).toBe('/app');
});
