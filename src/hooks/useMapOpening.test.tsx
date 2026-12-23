import { act, renderHook } from '@testing-library/react-native';

import { zoomTowards } from '../domain/pickerMap';
import { roughPosition, type PositionOutcome } from '../platform/location';
import { locationPermission } from '../platform/locationPermission';
import { useMapOpening } from './useMapOpening';

jest.mock('../platform/location', () => ({ roughPosition: jest.fn() }));
jest.mock('../platform/locationPermission', () => ({ locationPermission: jest.fn() }));

let onChange: () => void;
jest.mock('./useLocationAccessChange', () => ({
  useLocationAccessChange: (changed: () => void) => {
    onChange = changed;
  },
}));

const rough = roughPosition as jest.MockedFunction<typeof roughPosition>;
const permission = locationPermission as jest.MockedFunction<typeof locationPermission>;
const DAHAB = { latitude: 28.4955, longitude: 34.5178 };
const none = () => [];

/** A map that opens by asking, with the phone's answer in the test's hand. */
async function asking() {
  let answer!: (outcome: PositionOutcome) => void;
  rough.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { result } = await renderHook(() => useMapOpening());
  await act(async () => result.current.open('ask', none));
  expect(result.current.opening).toEqual({ state: 'asking' });
  return { result, answer: (outcome: PositionOutcome) => act(async () => answer(outcome)) };
}

beforeEach(() => {
  rough.mockReset();
  permission.mockReset();
});

it('opens on the diver when the phone finds them', async () => {
  const { result, answer } = await asking();
  await answer({ found: true, ...DAHAB });
  expect(result.current.opening).toEqual({ state: 'open', region: zoomTowards(DAHAB), refusal: null, around: DAHAB });
});

it('refused, it says why, and how a switch moved meanwhile stands', async () => {
  const { result, answer } = await asking();
  permission.mockResolvedValue('undetermined');
  onChange();
  await answer({ found: false, reason: 'denied' });
  expect(result.current.opening).toMatchObject({ state: 'open', refusal: { reason: 'denied', now: 'undetermined' }, around: null });
});

it('closed before the phone answered, it stays closed, and does not look again though access was allowed', async () => {
  const { result, answer } = await asking();
  permission.mockResolvedValue('granted');
  onChange();
  await act(async () => result.current.close());
  await answer({ found: false, reason: 'denied' });
  expect(result.current.opening).toEqual({ state: 'closed' });
  expect(rough).toHaveBeenCalledTimes(1);
});
