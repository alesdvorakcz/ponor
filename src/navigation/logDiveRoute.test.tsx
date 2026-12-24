import { renderRouter } from 'expo-router/testing-library';

import NewDiveRoute from '../app/dive/new';
import DiveFormScreen from '../screens/DiveFormScreen';

/**
 * **`/dive/new` hands the form the place its address names** (#157), over the real router. Here and not
 * beside the route, because expo-router takes every file under `src/app/` for a page.
 */
jest.mock('../screens/DiveFormScreen', () => ({ __esModule: true, default: jest.fn(() => null) }));

it.each([
  ['/dive/new?site=s-1', { kind: 'site', id: 's-1' }],
  ['/dive/new?center=c-1', { kind: 'center', id: 'c-1' }],
  ['/dive/new', null],
])('opens %s as a new dive from %j', async (initialUrl, from) => {
  await renderRouter({ 'dive/new': NewDiveRoute }, { initialUrl });
  expect((DiveFormScreen as unknown as jest.Mock).mock.lastCall?.[0]).toEqual({ mode: 'create', from });
});
