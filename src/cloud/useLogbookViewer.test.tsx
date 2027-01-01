import { renderHook } from '@testing-library/react-native';

import { useLogbookOwner } from './useLogbookOwner';
import { useLogbookViewer } from './useLogbookViewer';
import { usePlaceViewer } from './usePlaceViewer';

jest.mock('./useLogbookOwner', () => ({ useLogbookOwner: jest.fn() }));
jest.mock('./usePlaceViewer', () => ({ usePlaceViewer: jest.fn() }));

const GUEST = { signedIn: false, userId: null };
const ask = async (viewer: unknown, owner: unknown) => {
  (usePlaceViewer as jest.Mock).mockReturnValue(viewer);
  (useLogbookOwner as jest.Mock).mockReturnValue(owner);
  return (await renderHook(() => useLogbookViewer())).result.current;
};

it('is whoever is signed in', async () => {
  const me = { signedIn: true, userId: 'me' };
  expect(await ask(me, null)).toEqual(me);
  expect(await ask(me, { id: 'before', email: null })).toEqual(me);
});

it('is the diver whose logbook the phone keeps while nobody is signed in', async () => {
  expect(await ask(GUEST, { id: 'kept', email: null })).toEqual({ signedIn: true, userId: 'kept' });
});

it('is a guest on a phone that is nobody’s', async () => {
  expect(await ask(GUEST, null)).toEqual(GUEST);
});
