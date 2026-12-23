import { act, renderHook } from '@testing-library/react-native';

import { type PositionOutcome, type PositionRefusal } from '../platform/location';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { useLook } from './useLook';

jest.mock('../platform/locationPermission', () => ({ locationPermission: jest.fn() }));

let onChange: () => void;
jest.mock('./useLocationAccessChange', () => ({
  useLocationAccessChange: (changed: () => void) => {
    onChange = changed;
  },
}));

const permission = locationPermission as jest.MockedFunction<typeof locationPermission>;
const FOUND: PositionOutcome = { found: true, latitude: 28.4955, longitude: 34.5178 };
const refused = (reason: PositionRefusal): PositionOutcome => ({ found: false, reason });

/** The switch is moved to `to`, and the browser says so. */
const moveTo = (to: LocationPermissionState) => {
  permission.mockResolvedValue(to);
  onChange();
};

type Look = { answer: PositionOutcome; during?: () => void };
/** One look per entry, the switch moved while it is out where the entry says so; the last one repeats. */
async function looking(looks: Look[], wanted = () => true) {
  const left = [...looks];
  const find = jest.fn(async () => {
    const look = left.length > 1 ? left.shift()! : left[0]!;
    look.during?.();
    return look.answer;
  });
  const { result } = await renderHook(() => useLook());
  let looked: unknown;
  await act(async () => {
    looked = await result.current.look(find, wanted);
  });
  return { find, looked };
}

beforeEach(() => {
  permission.mockReset().mockResolvedValue('granted');
});

it.each([[FOUND], [refused('denied')], [refused('timedOut')]])(
  'the switch left alone, one look is the answer and nothing is read: %j',
  async (answer) => {
    const { find, looked } = await looking([{ answer }]);
    expect(looked).toEqual({ outcome: answer, now: null });
    expect(find).toHaveBeenCalledTimes(1);
    expect(permission).not.toHaveBeenCalled();
  },
);

it('a move from before the look is not one made during it', async () => {
  const { result } = await renderHook(() => useLook());
  onChange();
  const find = jest.fn(async () => refused('denied'));
  await expect(result.current.look(find, () => true)).resolves.toEqual({ outcome: refused('denied'), now: null });
  expect(find).toHaveBeenCalledTimes(1);
});

// The browser gives up a look when its switch is moved, and says *denied* of a switch that is not.
it.each(['denied', 'servicesOff'] as const)('allowed meanwhile and refused all the same (%s), it looks once more', async (reason) => {
  const { find, looked } = await looking([{ answer: refused(reason), during: () => moveTo('granted') }, { answer: FOUND }]);
  expect(looked).toEqual({ outcome: FOUND, now: null });
  expect(find).toHaveBeenCalledTimes(2);
});

// What a browser says whose own access the system has switched off, whatever it allows the page.
it('a second refusal stands', async () => {
  const { find, looked } = await looking([{ answer: refused('denied'), during: () => moveTo('granted') }, { answer: refused('denied') }]);
  expect(looked).toEqual({ outcome: refused('denied'), now: null });
  expect(find).toHaveBeenCalledTimes(2);
});

it.each([
  ['blocked', 'denied', refused('denied')],
  ['put back to asking', 'undetermined', refused('denied')],
  ['a read that failed', 'unknown', refused('denied')],
  // Ten or twenty seconds have gone already, and the answer is no word on the switch.
  ['allowed, and it took too long', 'granted', refused('timedOut')],
  ['allowed, and found', 'granted', FOUND],
  ['put back to asking, and found', 'undetermined', FOUND],
] as const)('%s meanwhile, it looks no more and says how the switch stands', async (_what, to, answer) => {
  const { find, looked } = await looking([{ answer, during: () => moveTo(to) }]);
  expect(looked).toEqual({ outcome: answer, now: to });
  expect(find).toHaveBeenCalledTimes(1);
});

// Without this the maps would say it took too long over a switch the diver has just blocked.
it.each(['timedOut', 'failed', 'servicesOff'] as const)('blocked meanwhile, a look that ends in %s is a refusal about the permission', async (reason) => {
  const { find, looked } = await looking([{ answer: refused(reason), during: () => moveTo('denied') }]);
  expect(looked).toEqual({ outcome: refused('denied'), now: 'denied' });
  expect(find).toHaveBeenCalledTimes(1);
});

it('moved again while the switch was being read, the newest word counts', async () => {
  const { result } = await renderHook(() => useLook());
  permission.mockImplementationOnce(async () => {
    moveTo('denied');
    return 'granted';
  });
  const find = jest.fn(async () => {
    onChange();
    return refused('denied');
  });
  await expect(result.current.look(find, () => true)).resolves.toEqual({ outcome: refused('denied'), now: 'denied' });
  expect(find).toHaveBeenCalledTimes(1);
});

it('nobody waiting any more, it does not look again', async () => {
  const { find } = await looking([{ answer: refused('denied'), during: () => moveTo('granted') }], () => false);
  expect(find).toHaveBeenCalledTimes(1);
});

it('a look that throws is a failed one', async () => {
  const { result } = await renderHook(() => useLook());
  const find = jest.fn().mockRejectedValue(new Error('no position'));
  await expect(result.current.look(find, () => true)).resolves.toEqual({ outcome: refused('failed'), now: null });
});

it('tells its caller of each move, looking or not', async () => {
  const moved = jest.fn();
  await renderHook(() => useLook(moved));
  onChange();
  onChange();
  expect(moved).toHaveBeenCalledTimes(2);
});
