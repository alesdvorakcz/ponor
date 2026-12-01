// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason DiveFormScreen.test.tsx's own preamble documents at length:
// every `jest.mock()` call is hoisted above every import, and its factory may only close over
// out-of-scope identifiers whose names start with `mock`/`require`.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';

import { attachProfile } from '../db/attachProfile';
import { db } from '../db/client';
import { useDives } from '../db/useDives';
import { useUnitSystem } from '../db/useUnitSystem';
import { dive } from '../domain/diveFixture';
import { mergedPatch, proposePairing } from '../domain/import/profileMerge';
import { suuntoJsonImporter } from '../domain/import/suunto';
import { type Dive, type Tank } from '../domain/types';
import { formatDepth, formatDiveDate, formatDuration, formatTemperature } from '../format/display';
import { t } from '../i18n';
import { forgetProfile, pendingProfile, type PendingProfile } from '../navigation/profilePick';
import { notify } from '../platform/notify';
import { renderInGestureRoot as render } from '../testing/gestureRoot';
import { fixtureImportedDive } from '../testing/suuntoFixture';
import AddProfileScreen from './AddProfileScreen';

/*
 * **The *Add profile* page** (#25, the spec's §2 and §5): what one dive-computer file would change on
 * a dive logged by hand, and the press that writes it. The merge itself is `profileMerge.test.ts`'s
 * and the writer `attachProfile.test.ts`'s; this file is about what the page lists, in what order
 * and in which units, and what one press of *Add profile* does with the writer's answer.
 */

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../db/attachProfile', () => ({ attachProfile: jest.fn() }));
jest.mock('../navigation/profilePick', () => ({ pendingProfile: jest.fn(), forgetProfile: jest.fn() }));
// The refusal alerts stay real (`screens/attachRefusal.ts`, their one owner); only the dialog is faked.
jest.mock('../platform/notify', () => ({ notify: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));

const mockUseDives = useDives as jest.Mock;
const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockAttach = attachProfile as jest.Mock;
const mockPending = pendingProfile as jest.Mock;
const mockForget = forgetProfile as jest.Mock;
const mockNotify = notify as jest.Mock;
const mockBack = router.back as jest.Mock;
const mockPush = router.push as jest.Mock;

/** The committed Suunto D5 export, through the real importer: 19 Feb 2026, 11:22, 24.33 m, 37 min. */
const IMPORTED = fixtureImportedDive();
const FILE = IMPORTED.dive;
const SOURCE = suuntoJsonImporter.source;
const TOKEN = 'token-1';

/** A file's figure the fixture is known to carry, narrowed for the arithmetic below. */
function carried<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('the fixture no longer carries this value');
  return value;
}

/** A dive whose measured fields are the file's exactly, so a case changes only what it names. */
const AS_FILE = {
  date: FILE.date,
  timeIn: carried(FILE.timeIn),
  maxDepthM: carried(FILE.maxDepthM),
  durationMin: carried(FILE.durationMin),
  avgDepthM: carried(FILE.avgDepthM),
  waterTempC: carried(FILE.waterTempC),
};

const backGas: Tank = {
  role: 'back', material: 'alu', configuration: 'single', sizeL: 11.1, workingBar: 207,
  o2Pct: 21, hePct: null, startBar: 200, endBar: 50, sizeBasis: null,
};

/** What the dive page registered for the token. */
function entry(over: Partial<PendingProfile> = {}): PendingProfile {
  return {
    diveId: 'target',
    source: SOURCE,
    label: suuntoJsonImporter.label(),
    fileName: 'Suunto-2026-02-19.json',
    imported: IMPORTED,
    same: false,
    ...over,
  };
}

/** What `useDives()` holds — a fresh array and map per call, as the real hook hands back. */
function stubDives(dives: Dive[], numbers: [string, number][]) {
  mockUseDives.mockImplementation(() => ({
    dives: [...dives],
    numbers: new Map(numbers),
    resolved: true,
    error: undefined,
    settingsError: undefined,
  }));
}

async function renderPage(
  target: Dive,
  {
    logbook = [target],
    numbers = [[target.id, 131]],
    pending = entry(),
  }: { logbook?: Dive[]; numbers?: [string, number][]; pending?: PendingProfile | null } = {},
): Promise<RenderResult> {
  stubDives(logbook, numbers);
  mockPending.mockReturnValue(pending);
  return render(<AddProfileScreen diveId="target" token={TOKEN} />);
}

function textIn(screen: RenderResult): string[] {
  return (screen.root?.queryAll((n) => n.type === 'Text') ?? [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

const CHANGES = () => t('addProfile.changes');
const FILLS = () => t('addProfile.fills');

/** The lines of one group, from under its title to the next group's title or the *stays* line. */
function group(lines: string[], title: string): string[] | null {
  const start = lines.indexOf(title);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line === CHANGES() || line === FILLS() || line === t('addProfile.stays'));
  return end === -1 ? rest : rest.slice(0, end);
}

const yours = (value: string | null) => t('addProfile.yours', { value: value ?? '' });
const depth = (metres: number, units: 'metric' | 'imperial' = 'metric') => formatDepth(metres, units) ?? '';

function findControl(screen: RenderResult, label: string) {
  return (screen.root?.queryAll((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === label) ?? [])[0];
}

async function press(screen: RenderResult, label: string) {
  const node = findControl(screen, label);
  if (!node) throw new Error(`AddProfileScreen rendered no control labelled ${label}`);
  await fireEvent.press(node);
}

const SAVE = () => t('addProfile.save');

/** A promise the test settles itself, for what happens while the write is still out. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseUnitSystem.mockReturnValue('metric');
  mockAttach.mockResolvedValue({ written: true });
});

describe('the head and the profile', () => {
  it('says what the page is, which dive, and which computer the file is from', async () => {
    const screen = await renderPage(dive({ id: 'target', date: '2026-02-19' }));
    const lines = textIn(screen);
    expect(lines).toContain('Add profile');
    expect(lines).toContain(`Dive #131 · ${formatDiveDate('2026-02-19')} · from Suunto D5`);
  });

  it('names the importer when the file does not name its device', async () => {
    const unnamed = { ...IMPORTED, dive: { ...FILE, importDevice: null } };
    const screen = await renderPage(dive({ id: 'target', date: '2026-02-19' }), { pending: entry({ imported: unnamed }) });
    expect(textIn(screen)).toContain(
      t('addProfile.sub', { number: 131, date: formatDiveDate('2026-02-19'), device: suuntoJsonImporter.label() }),
    );
  });

  it('draws the file’s profile', async () => {
    const screen = await renderPage(dive({ id: 'target', date: '2026-02-19' }));
    expect(textIn(screen)).toContain(t('group.profile'));
  });

  // §0.4: nothing is drawn without a real series — no card, not an empty one.
  it('draws no card for a file with no profile, and still lists what it measured', async () => {
    const noSeries = { ...IMPORTED, series: null };
    const screen = await renderPage(dive({ id: 'target', date: '2026-02-19' }), { pending: entry({ imported: noSeries }) });
    const lines = textIn(screen);
    expect(lines).not.toContain(t('group.profile'));
    expect(group(lines, FILLS())).toContain(t('field.maxDepth'));
  });
});

describe('what the file measured', () => {
  it('lists the changes with what the diver had under each, then the fills', async () => {
    const screen = await renderPage(
      dive({ id: 'target', date: AS_FILE.date, timeIn: '11:00', maxDepthM: 25, durationMin: 40 }),
    );
    const lines = textIn(screen);
    expect(group(lines, CHANGES())).toEqual([
      t('field.timeIn'),
      AS_FILE.timeIn,
      'yours: 11:00',
      t('field.maxDepth'),
      depth(AS_FILE.maxDepthM),
      yours(depth(25)),
      t('field.duration'),
      formatDuration(AS_FILE.durationMin),
      yours(formatDuration(40)),
    ]);
    expect(group(lines, FILLS())).toEqual([
      t('field.avgDepth'),
      depth(AS_FILE.avgDepthM),
      t('field.waterTemp'),
      formatTemperature(AS_FILE.waterTempC, 'metric'),
    ]);
    expect(lines).toContain('Site, buddy, notes, gear and the rest stay as you wrote them.');
  });

  it('draws no group that has nothing in it', async () => {
    const onlyChanges = await renderPage(dive({ id: 'target', ...AS_FILE, durationMin: 40 }));
    expect(group(textIn(onlyChanges), CHANGES())).toEqual([
      t('field.duration'),
      formatDuration(AS_FILE.durationMin),
      yours(formatDuration(40)),
    ]);
    expect(group(textIn(onlyChanges), FILLS())).toBeNull();
    await onlyChanges.unmount();

    const onlyFills = await renderPage(dive({ id: 'target', ...AS_FILE, waterTempC: null }));
    expect(group(textIn(onlyFills), CHANGES())).toBeNull();
    expect(group(textIn(onlyFills), FILLS())).toEqual([t('field.waterTemp'), formatTemperature(AS_FILE.waterTempC, 'metric')]);
  });

  // Spec §3: equal at display precision is equal. A typed 24.3 m against the computer's 24.33 m is
  // not a change anyone could see.
  it('does not list a value that reads the same in metres', async () => {
    const screen = await renderPage(dive({ id: 'target', ...AS_FILE, maxDepthM: 24.3 }));
    const lines = textIn(screen);
    expect(lines).not.toContain(t('field.maxDepth'));
    expect(group(lines, CHANGES())).toBeNull();
  });

  // Review Focus 1: the comparison and the rows are both in the diver's units.
  it('compares and lists in feet and Fahrenheit for an imperial diver', async () => {
    mockUseUnitSystem.mockReturnValue('imperial');
    // 24.4 m and 24.33 m are both 80 ft (and 24.4 m against 24.3 m in metres).
    const screen = await renderPage(dive({ id: 'target', ...AS_FILE, maxDepthM: 24.4, avgDepthM: 15, waterTempC: null }));
    const lines = textIn(screen);
    expect(depth(24.4, 'imperial')).toBe(depth(AS_FILE.maxDepthM, 'imperial'));
    expect(lines).not.toContain(t('field.maxDepth'));
    expect(group(lines, CHANGES())).toEqual([
      t('field.avgDepth'),
      depth(AS_FILE.avgDepthM, 'imperial'),
      yours(depth(15, 'imperial')),
    ]);
    expect(group(lines, FILLS())).toEqual([t('field.waterTemp'), formatTemperature(AS_FILE.waterTempC, 'imperial')]);
    expect(lines).not.toContain(depth(AS_FILE.avgDepthM));
  });

  // Strip 5: the diver's one worry is the wrong file for the day.
  it('warns when the file is from another day, and lists the date first', async () => {
    const screen = await renderPage(dive({ id: 'target', ...AS_FILE, date: '2026-02-20', durationMin: 40 }));
    const lines = textIn(screen);
    expect(lines).toContain(
      `This file is from ${formatDiveDate('2026-02-19')}, the dive from ${formatDiveDate('2026-02-20')}. Check it is the right file.`,
    );
    expect(group(lines, CHANGES())?.slice(0, 3)).toEqual([
      t('field.date'),
      formatDiveDate('2026-02-19'),
      yours(formatDiveDate('2026-02-20')),
    ]);
  });

  it('gives no warning when the file is from the dive’s own day', async () => {
    const screen = await renderPage(dive({ id: 'target', ...AS_FILE, durationMin: 40 }));
    expect(textIn(screen).some((line) => line.startsWith('This file is from'))).toBe(false);
  });

  // Spec §2.3: within a day a timed dive sorts before an untimed one, ahead of hand order.
  it('says the dive’s new number when the file’s time moves it', async () => {
    const sibling = dive({ id: 'sibling', date: AS_FILE.date, manualOrder: 0 });
    const target = dive({ id: 'target', date: AS_FILE.date });
    const screen = await renderPage(target, {
      logbook: [sibling, target],
      numbers: [['sibling', 130], ['target', 131]],
    });
    const lines = textIn(screen);
    expect(group(lines, FILLS())).toContain('This makes it dive #130.');
  });

  it('says nothing about the number when it holds', async () => {
    const sibling = dive({ id: 'sibling', date: AS_FILE.date, manualOrder: 0 });
    const target = dive({ id: 'target', date: AS_FILE.date, timeIn: '07:00' });
    const screen = await renderPage(target, {
      logbook: [sibling, target],
      numbers: [['target', 130], ['sibling', 131]],
    });
    expect(textIn(screen).some((line) => line.startsWith('This makes it dive'))).toBe(false);
  });
});

// Spec §5: the dive already carries this file's identity, so the merge happened before.
describe('the same file again', () => {
  const stamped = dive({
    id: 'target',
    date: '2026-02-20',
    maxDepthM: 30,
    importSource: SOURCE,
    importId: IMPORTED.importId,
  });

  it('shows only the profile, the line that says so, and the button', async () => {
    const screen = await renderPage(stamped, { pending: entry({ same: true }) });
    const lines = textIn(screen);
    expect(lines).toContain(t('group.profile'));
    expect(lines).toContain("This file's values are already on this dive.");
    expect(group(lines, CHANGES())).toBeNull();
    expect(group(lines, FILLS())).toBeNull();
    expect(lines).not.toContain(t('addProfile.stays'));
    expect(lines.some((line) => line.startsWith('This file is from'))).toBe(false);
    expect(findControl(screen, SAVE())).toBeDefined();
  });

  it('writes the profile only', async () => {
    const screen = await renderPage(stamped, { pending: entry({ same: true }) });
    await press(screen, SAVE());
    expect(mockAttach).toHaveBeenCalledWith(db, 'target', {
      source: SOURCE,
      importId: IMPORTED.importId,
      patch: null,
      series: IMPORTED.series,
    });
  });
});

describe('Add profile', () => {
  const target = dive({ id: 'target', date: AS_FILE.date, maxDepthM: 25, tanks: [backGas] });

  it('writes the merged patch and the series, then goes back to the dive', async () => {
    const write = deferred<{ written: true }>();
    mockAttach.mockReturnValue(write.promise);
    const screen = await renderPage(target);
    await press(screen, SAVE());
    expect(mockAttach).toHaveBeenCalledWith(db, 'target', {
      source: SOURCE,
      importId: IMPORTED.importId,
      patch: mergedPatch(target, IMPORTED, SOURCE, {
        pairing: proposePairing(target.tanks, FILE.tanks ?? []),
        refused: new Set(),
      }),
      series: IMPORTED.series,
    });
    expect(mockBack).not.toHaveBeenCalled();
    await act(async () => write.resolve({ written: true }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // Review Focus 2.
  it('ignores a second press while the first is writing', async () => {
    const write = deferred<{ written: true }>();
    mockAttach.mockReturnValue(write.promise);
    const screen = await renderPage(target);
    await press(screen, SAVE());
    await press(screen, SAVE());
    expect(mockAttach).toHaveBeenCalledTimes(1);
    await act(async () => write.resolve({ written: true }));
    expect(mockAttach).toHaveBeenCalledTimes(1);
  });

  // The write lands under the page while it leaves: the live read then holds the patched dive,
  // and the page must not empty its lists on the way out.
  it('keeps showing what was confirmed while the write lands', async () => {
    const write = deferred<{ written: true }>();
    mockAttach.mockReturnValue(write.promise);
    const screen = await renderPage(target);
    const before = group(textIn(screen), CHANGES());
    await press(screen, SAVE());
    stubDives([{ ...target, ...AS_FILE }], [['target', 131]]);
    await screen.rerender(<AddProfileScreen diveId="target" token={TOKEN} />);
    expect(group(textIn(screen), CHANGES())).toEqual(before);
    await act(async () => write.resolve({ written: true }));
  });

  it('says it could not save, and stays to be tried again', async () => {
    mockAttach.mockRejectedValueOnce(new Error('disk full'));
    const screen = await renderPage(target);
    await press(screen, SAVE());
    expect(textIn(screen)).toContain("Couldn't save. Try again.");
    expect(mockBack).not.toHaveBeenCalled();
    await press(screen, SAVE());
    expect(mockAttach).toHaveBeenCalledTimes(2);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // Review Focus 3.
  it('says so and goes back when the dive was deleted meanwhile', async () => {
    mockAttach.mockResolvedValue({ written: false, refusal: { kind: 'gone' } });
    const screen = await renderPage(target);
    await press(screen, SAVE());
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({ title: 'This dive was deleted', body: 'Nothing was saved.' });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('refuses a file another dive took meanwhile, naming it, and stays', async () => {
    mockAttach.mockResolvedValue({ written: false, refusal: { kind: 'heldBy', diveId: 'd47' } });
    const held = dive({ id: 'd47', date: '2026-01-28', siteName: 'Blue Hole' });
    const screen = await renderPage(target, { logbook: [held, target], numbers: [['d47', 47], ['target', 131]] });
    await press(screen, SAVE());
    expect(mockNotify).toHaveBeenCalledTimes(1);
    const notice = mockNotify.mock.calls[0][0];
    expect(notice.title).toBe('This profile is already on dive #47');
    expect(notice.body).toBe(`${formatDiveDate('2026-01-28')} · Blue Hole. If that dive is a duplicate, delete it and try again.`);
    expect(mockBack).not.toHaveBeenCalled();
    notice.action.onPress();
    expect(mockPush).toHaveBeenCalledWith('/dive/d47');
  });
});

describe('the way out', () => {
  it('leaves without writing', async () => {
    const screen = await renderPage(dive({ id: 'target', date: AS_FILE.date }));
    await press(screen, t('back.cancelLabel'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockAttach).not.toHaveBeenCalled();
  });

  // Review Focus 5: a JS reload under the page loses the registry.
  it('steps back without writing when the token is unknown', async () => {
    const screen = await renderPage(dive({ id: 'target', date: AS_FILE.date }), { pending: null });
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(findControl(screen, SAVE())).toBeUndefined();
    expect(mockAttach).not.toHaveBeenCalled();
  });

  it('steps back when the token is another dive’s', async () => {
    await renderPage(dive({ id: 'target', date: AS_FILE.date }), { pending: entry({ diveId: 'other' }) });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // The first way off the page wins: a Cancel that popped the page while the write was out would
  // be followed by the save's own leaving, which would pop the dive under it too.
  it('stands Cancel down once a save has started, so the page is left once', async () => {
    const write = deferred<{ written: true }>();
    mockAttach.mockReturnValue(write.promise);
    const screen = await renderPage(dive({ id: 'target', date: AS_FILE.date, maxDepthM: 25 }));
    await press(screen, SAVE());
    await press(screen, t('back.cancelLabel'));
    await act(async () => write.resolve({ written: true }));
    expect(mockAttach).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // A swipe back cannot be stood down: the page goes while the write is out, and when it answers
  // nothing more is navigated or said.
  it.each([
    ['written', { written: true }],
    ['refused, the dive gone', { written: false, refusal: { kind: 'gone' } }],
    ['refused, the file taken', { written: false, refusal: { kind: 'heldBy', diveId: 'd47' } }],
  ])('does nothing more when the page has gone before the write answered (%s)', async (_case, answer) => {
    const write = deferred<unknown>();
    mockAttach.mockReturnValue(write.promise);
    const screen = await renderPage(dive({ id: 'target', date: AS_FILE.date, maxDepthM: 25 }));
    await press(screen, SAVE());
    await screen.unmount();
    await act(async () => write.resolve(answer));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('forgets the file when the page closes', async () => {
    const screen = await renderPage(dive({ id: 'target', date: AS_FILE.date }));
    expect(mockForget).not.toHaveBeenCalled();
    await screen.unmount();
    expect(mockForget).toHaveBeenCalledWith(TOKEN);
  });
});
