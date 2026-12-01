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
const mockReplace = router.replace as jest.Mock;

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
function stubDives(
  dives: Dive[],
  numbers: [string, number][],
  { resolved = true, error }: { resolved?: boolean; error?: Error } = {},
) {
  mockUseDives.mockImplementation(() => ({
    dives: [...dives],
    numbers: new Map(numbers),
    resolved,
    error,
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
const GAS = () => t('addProfile.gas');
const SETTINGS = () => t('addProfile.settings');

/** The lines of one group, from under its title to the next group's title or the *stays* line. */
function group(lines: string[], title: string): string[] | null {
  const start = lines.indexOf(title);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const ends = [CHANGES(), FILLS(), GAS(), SETTINGS(), t('addProfile.stays')];
  const end = rest.findIndex((line) => ends.includes(line));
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
    expect(group(lines, GAS())).toBeNull();
    expect(group(lines, SETTINGS())).toBeNull();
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

/** A cylinder with nothing said about it but what a case names. */
function cyl(over: Partial<Tank>): Tank {
  return {
    role: 'back', material: null, configuration: 'single', sizeL: null, workingBar: null,
    o2Pct: 21, hePct: null, startBar: null, endBar: null, sizeBasis: null, ...over,
  };
}

/** A mix as the importer reads one off the watch: no material, no rig, O₂ and He as figures. */
function gasOnWatch(over: Partial<Tank>): Tank {
  return cyl({ configuration: null, hePct: 0, ...over });
}

/** The committed file, its gases replaced by the case's own. */
function fileWith(gases: Tank[]): PendingProfile {
  return entry({ imported: { ...IMPORTED, dive: { ...FILE, tanks: gases } } });
}

/** The dive the file goes on: its measured values the file's, so only the gas groups are drawn. */
const onDive = (tanks: Tank[]) => dive({ id: 'target', ...AS_FILE, tanks });

/** A setting's pill, by the row it stands in, its value and where the value comes from. */
function pillLabel(row: string, value: string, source?: 'computer' | 'yoursWord' | 'assumed'): string {
  const said = source === undefined ? value : `${value}, ${t(`addProfile.${source}`)}`;
  return t('field.labelValue', { label: row, value: said });
}

function isSelected(screen: RenderResult, label: string): boolean | undefined {
  const node = findControl(screen, label);
  if (!node) throw new Error(`AddProfileScreen rendered no control labelled ${label}`);
  return node.props.accessibilityState?.selected;
}

/** The text of the pairing sheet, when it is up: the one view a screen reader is held inside. */
function sheetLines(screen: RenderResult): string[] | null {
  const sheet = (screen.root?.queryAll((n) => n.props?.accessibilityViewIsModal === true) ?? [])[0];
  if (!sheet) return null;
  return sheet
    .queryAll((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/** The patch the one press of *Add profile* handed the writer. */
async function savedPatch(screen: RenderResult) {
  await press(screen, SAVE());
  expect(mockAttach).toHaveBeenCalledTimes(1);
  return mockAttach.mock.calls[0][2].patch;
}

const pairingRow = (title: string, target: string) => t('field.labelValue', { label: title, value: target });

// Spec §2 item 5 and §4 (board strip 4): one row per gas the file names, the cylinder it goes to,
// and under it what the computer's transmitter measured there.
describe('the gases and cylinders', () => {
  it('pairs each gas with a cylinder, and lists its pressures under it with the diver’s own', async () => {
    const screen = await renderPage(
      onDive([cyl({ sizeL: 15, workingBar: 232, startBar: 200, endBar: 50 })]),
      { pending: fileWith([gasOnWatch({ sizeL: 12, workingBar: 200, startBar: 198, endBar: 62 })]) },
    );
    expect(group(textIn(screen), GAS())).toEqual([
      'Gas 1 · Air',
      'transmitter',
      '→',
      'Back gas · 15 l',
      t('field.pressure'),
      '198 → 62 bar',
      'yours: 200 → 50 bar',
    ]);
  });

  it('opens the sheet for a gas’s row, and a cylinder another gas held leaves that gas unused', async () => {
    const screen = await renderPage(
      onDive([
        cyl({ sizeL: 12, startBar: 200, endBar: 60 }),
        cyl({ role: 'deco', sizeL: 7, o2Pct: 50 }),
      ]),
      {
        pending: fileWith([
          gasOnWatch({ startBar: 205, endBar: 58 }),
          gasOnWatch({ role: 'deco', o2Pct: 50 }),
          gasOnWatch({ role: 'deco', o2Pct: 80 }),
        ]),
      },
    );
    expect(group(textIn(screen), GAS())).toEqual([
      'Gas 1 · Air',
      'transmitter',
      '→',
      'Back gas · 12 l',
      t('field.pressure'),
      '205 → 58 bar',
      'yours: 200 → 60 bar',
      'Gas 2 · EAN50',
      '→',
      'Deco · 7 l',
      'Gas 3 · EAN80',
      '→',
      "Don't use",
    ]);
    expect(sheetLines(screen)).toBeNull();

    await press(screen, pairingRow('Gas 3 · EAN80', "Don't use"));
    expect(sheetLines(screen)).toEqual([
      'Gas 3 · EAN80',
      'goes to',
      'Back gas · 12 l · Air',
      'gas 1 goes here',
      'Deco · 7 l · EAN50',
      'gas 2 goes here',
      'Add as a new cylinder',
      'a cylinder this dive did not list yet',
      "Don't use",
      'a mix set on the computer, not a cylinder you carried',
      'Cancel',
    ]);
    expect(isSelected(screen, "Don't use")).toBe(true);
    expect(isSelected(screen, 'Deco · 7 l · EAN50')).toBe(false);

    await press(screen, 'Deco · 7 l · EAN50');
    expect(sheetLines(screen)).toBeNull();
    expect(group(textIn(screen), GAS())?.slice(7)).toEqual([
      'Gas 2 · EAN50',
      '→',
      "Don't use",
      'Gas 3 · EAN80',
      '→',
      'Deco · 7 l',
    ]);
  });

  it('closes the sheet on Cancel and changes nothing', async () => {
    const screen = await renderPage(onDive([cyl({ sizeL: 15 })]), { pending: fileWith([gasOnWatch({ sizeL: 12 })]) });
    await press(screen, pairingRow('Gas 1 · Air', 'Back gas · 15 l'));
    expect(isSelected(screen, 'Back gas · 15 l · Air')).toBe(true);
    await press(screen, t('common.cancel'));
    expect(sheetLines(screen)).toBeNull();
    expect(findControl(screen, pairingRow('Gas 1 · Air', 'Back gas · 15 l'))).toBeDefined();
  });

  // Board strip 4, frame 3: one transmitter on a sidemount rig.
  it('says the other side of a sidemount pair keeps the diver’s pressures, and names its settings for the pair', async () => {
    const side = { sizeL: 11.1, material: 'alu', workingBar: 207 } as const;
    const screen = await renderPage(
      onDive([
        cyl({ role: 'left', ...side, startBar: 200, endBar: 70 }),
        cyl({ role: 'right', ...side, startBar: 200, endBar: 80 }),
      ]),
      { pending: fileWith([gasOnWatch({ sizeL: 12, workingBar: 200, startBar: 205, endBar: 75 })]) },
    );
    const lines = textIn(screen);
    expect(group(lines, GAS())).toEqual([
      'Gas 1 · Air',
      'transmitter',
      '→',
      'Left · 11.1 l',
      t('field.pressure'),
      '205 → 75 bar',
      'yours: 200 → 70 bar',
      'Right keeps your pressures, 200 → 80 bar: the file has one transmitter.',
    ]);
    expect(group(lines, SETTINGS())).toEqual([
      'The computer’s value is chosen. Tap yours to keep it.',
      'Sidemount · size',
      '12 l',
      'computer',
      '11.1 l',
      'yours',
      'Sidemount · working pressure',
      '200 bar',
      'computer',
      '207 bar',
      'yours',
    ]);
  });

  // Review ruling R8: two transmitters on a sidemount pair. The pair's settings are offered once, so
  // one row per setting — and a refusal there holds for both sides.
  it('offers a sidemount pair’s settings once when both sides had a transmitter', async () => {
    const side = { sizeL: 11.1, material: 'alu', workingBar: 207 } as const;
    const screen = await renderPage(
      onDive([
        cyl({ role: 'left', ...side, startBar: 200, endBar: 70 }),
        cyl({ role: 'right', ...side, startBar: 200, endBar: 80 }),
      ]),
      {
        pending: fileWith([
          gasOnWatch({ sizeL: 12, workingBar: 200, startBar: 205, endBar: 75 }),
          gasOnWatch({ sizeL: 12, workingBar: 200, startBar: 210, endBar: 90 }),
        ]),
      },
    );
    const lines = textIn(screen);
    expect(group(lines, GAS())).toEqual([
      'Gas 1 · Air',
      'transmitter',
      '→',
      'Left · 11.1 l',
      t('field.pressure'),
      '205 → 75 bar',
      'yours: 200 → 70 bar',
      'Gas 2 · Air',
      'transmitter',
      '→',
      'Right · 11.1 l',
      t('field.pressure'),
      '210 → 90 bar',
      'yours: 200 → 80 bar',
    ]);
    expect(lines.filter((line) => line === 'Sidemount · size')).toHaveLength(1);
    expect(lines.filter((line) => line === 'Sidemount · working pressure')).toHaveLength(1);

    await press(screen, pillLabel('Sidemount · size', '11.1 l', 'yoursWord'));
    const patch = await savedPatch(screen);
    expect(patch.tanks[0]).toMatchObject({ role: 'left', sizeL: 11.1, workingBar: 200, startBar: 205, endBar: 75 });
    expect(patch.tanks[1]).toMatchObject({ role: 'right', sizeL: 11.1, workingBar: 200, startBar: 210, endBar: 90 });
  });

  // The line gives its reason only when the file bears it out: with two transmitters, the other
  // side keeps the diver's pressures because the diver moved its gas away, not because the file
  // has one transmitter.
  it('says the other side keeps the diver’s pressures without a reason the file does not bear out', async () => {
    const side = { sizeL: 11.1, material: 'alu', workingBar: 207 } as const;
    const screen = await renderPage(
      onDive([
        cyl({ role: 'left', ...side, startBar: 200, endBar: 70 }),
        cyl({ role: 'right', ...side, startBar: 200, endBar: 80 }),
      ]),
      {
        pending: fileWith([
          gasOnWatch({ sizeL: 12, workingBar: 200, startBar: 205, endBar: 75 }),
          gasOnWatch({ sizeL: 12, workingBar: 200, startBar: 210, endBar: 90 }),
        ]),
      },
    );
    await press(screen, pairingRow('Gas 2 · Air', 'Right · 11.1 l'));
    await press(screen, "Don't use");
    const lines = group(textIn(screen), GAS());
    expect(lines).toContain('Right keeps your pressures, 200 → 80 bar.');
    expect(lines?.some((line) => line.includes('one transmitter'))).toBe(false);
  });

  // Review ruling R7: two cylinders of one role are told apart by their mix, in the rows and in
  // what a screen reader hears.
  it('tells two cylinders of the same role apart by their mix', async () => {
    const screen = await renderPage(
      onDive([
        cyl({ sizeL: 12 }),
        cyl({ role: 'deco', sizeL: 7, o2Pct: 50 }),
        cyl({ role: 'deco', sizeL: 7, o2Pct: 100 }),
      ]),
      {
        pending: fileWith([
          gasOnWatch({}),
          gasOnWatch({ role: 'deco', o2Pct: 50, sizeL: 11.1 }),
          gasOnWatch({ role: 'deco', o2Pct: 100, sizeL: 5.7 }),
        ]),
      },
    );
    const lines = textIn(screen);
    expect(group(lines, GAS())).toEqual([
      'Gas 1 · Air',
      '→',
      'Back gas · 12 l',
      'Gas 2 · EAN50',
      '→',
      'Deco · EAN50 · 7 l',
      'Gas 3 · O₂',
      '→',
      'Deco · O₂ · 7 l',
    ]);
    expect(group(lines, SETTINGS())).toEqual([
      'The computer’s value is chosen. Tap yours to keep it.',
      'Deco · EAN50 · size',
      '11.1 l',
      'computer',
      '7 l',
      'yours',
      'Deco · O₂ · size',
      '5.7 l',
      'computer',
      '7 l',
      'yours',
    ]);
    expect(findControl(screen, pairingRow('Gas 2 · EAN50', 'Deco · EAN50 · 7 l'))).toBeDefined();
    expect(findControl(screen, pillLabel('Deco · EAN50 · size', '7 l', 'yoursWord'))).toBeDefined();
    expect(findControl(screen, pillLabel('Deco · O₂ · size', '7 l', 'yoursWord'))).toBeDefined();
  });

  it('falls back to the size, then to a number, when the mix does not tell them apart', async () => {
    const bySize = await renderPage(
      onDive([cyl({ sizeL: 12 }), cyl({ role: 'stage', sizeL: 7, o2Pct: 32 }), cyl({ role: 'stage', sizeL: 11.1, o2Pct: 32 })]),
      { pending: fileWith([gasOnWatch({}), gasOnWatch({ role: 'stage', o2Pct: 32, sizeL: 10 })]) },
    );
    // The size already names the stage in its row; the setting's label needs it said.
    expect(group(textIn(bySize), GAS())?.slice(3)).toEqual(['Gas 2 · EAN32', '→', 'Stage · 7 l']);
    expect(group(textIn(bySize), SETTINGS())?.slice(1)).toEqual(['Stage · 7 l · size', '10 l', 'computer', '7 l', 'yours']);
    await bySize.unmount();

    const twins = cyl({ role: 'stage', sizeL: 7, o2Pct: 32 });
    const byNumber = await renderPage(onDive([cyl({ sizeL: 12 }), twins, twins]), {
      pending: fileWith([gasOnWatch({}), gasOnWatch({ role: 'stage', o2Pct: 32 }), gasOnWatch({ role: 'stage', o2Pct: 32 })]),
    });
    expect(group(textIn(byNumber), GAS())?.slice(3)).toEqual([
      'Gas 2 · EAN32',
      '→',
      'Stage 1 · 7 l',
      'Gas 3 · EAN32',
      '→',
      'Stage 2 · 7 l',
    ]);
    // The sheet's cards say role, size and mix, so only the number tells these two apart there too.
    await press(byNumber, pairingRow('Gas 2 · EAN32', 'Stage 1 · 7 l'));
    expect(sheetLines(byNumber)?.slice(4, 8)).toEqual([
      'Stage 1 · 7 l · EAN32',
      'gas 2 goes here',
      'Stage 2 · 7 l · EAN32',
      'gas 3 goes here',
    ]);
  });

  it('draws no gas group for a file that names no gas', async () => {
    const screen = await renderPage(onDive([cyl({ sizeL: 15 })]), { pending: fileWith([]) });
    const lines = textIn(screen);
    expect(group(lines, GAS())).toBeNull();
    expect(group(lines, SETTINGS())).toBeNull();
  });
});

// Spec §3 (board strip 3, the owner's pick A): what was only set on the watch is offered as two
// pills, the computer's chosen.
describe('the computer’s settings', () => {
  const fifteen = () => onDive([cyl({ sizeL: 15, startBar: 200, endBar: 50 })]);
  const twelve = () => fileWith([gasOnWatch({ sizeL: 12, workingBar: 200 })]);

  it('offers each setting as two pills, the computer’s chosen, and the diver’s or Leave empty beside it', async () => {
    const screen = await renderPage(fifteen(), { pending: twelve() });
    expect(group(textIn(screen), SETTINGS())).toEqual([
      'The computer’s value is chosen. Tap yours to keep it.',
      'Size',
      '12 l',
      'computer',
      '15 l',
      'yours',
      'Working pressure',
      '200 bar',
      'computer',
      'Leave empty',
    ]);
    expect(isSelected(screen, pillLabel('Size', '12 l', 'computer'))).toBe(true);
    expect(isSelected(screen, pillLabel('Size', '15 l', 'yoursWord'))).toBe(false);
    expect(isSelected(screen, pillLabel('Working pressure', '200 bar', 'computer'))).toBe(true);
    expect(isSelected(screen, pillLabel('Working pressure', 'Leave empty'))).toBe(false);
  });

  it('keeps the diver’s value when it is tapped, and the computer’s when that is tapped back', async () => {
    const screen = await renderPage(fifteen(), { pending: twelve() });
    await press(screen, pillLabel('Size', '15 l', 'yoursWord'));
    await press(screen, pillLabel('Working pressure', 'Leave empty'));
    expect(isSelected(screen, pillLabel('Size', '15 l', 'yoursWord'))).toBe(true);
    expect(isSelected(screen, pillLabel('Size', '12 l', 'computer'))).toBe(false);
    await press(screen, pillLabel('Working pressure', '200 bar', 'computer'));

    const patch = await savedPatch(screen);
    expect(patch.tanks).toHaveLength(1);
    expect(patch.tanks[0]).toMatchObject({ sizeL: 15, workingBar: 200, startBar: 200, endBar: 50 });
  });

  it('leaves the field empty when Leave empty is tapped', async () => {
    const screen = await renderPage(fifteen(), { pending: twelve() });
    await press(screen, pillLabel('Working pressure', 'Leave empty'));
    const patch = await savedPatch(screen);
    expect(patch.tanks[0]).toMatchObject({ sizeL: 12, workingBar: null });
  });

  // Spec §3: an assumed cylinder is one unit, offered once, against the assumption's own name.
  it('offers an assumed cylinder as one row, against the assumption by name', async () => {
    const al80 = cyl({ sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: 'assumed' });
    const screen = await renderPage(onDive([al80]), { pending: twelve() });
    expect(group(textIn(screen), SETTINGS())).toEqual([
      'The computer’s value is chosen. Tap yours to keep it.',
      'Size',
      '12 l · 200 bar',
      'computer',
      'AL80',
      'assumed',
    ]);
    await press(screen, pillLabel('Size', 'AL80', 'assumed'));
    const patch = await savedPatch(screen);
    expect(patch.tanks[0]).toMatchObject({ sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: 'assumed' });
  });

  // Spec §3: equal at display precision is equal — and the computer's precise figure is written.
  it('does not draw a setting whose two values read the same, and still writes the computer’s', async () => {
    // 200.3 bar and 200 bar both read *200 bar*; the mix beside them does differ.
    const screen = await renderPage(onDive([cyl({ sizeL: 12, workingBar: 200.3, o2Pct: 32 })]), { pending: twelve() });
    expect(group(textIn(screen), SETTINGS())).toEqual([
      'The computer’s value is chosen. Tap yours to keep it.',
      t('field.gas'),
      'Air',
      'computer',
      'EAN32',
      'yours',
    ]);
    const patch = await savedPatch(screen);
    expect(patch.tanks[0]).toMatchObject({ sizeL: 12, workingBar: 200, o2Pct: 21 });
  });

  // Controller ruling: only a 'value' offer may be hidden as alike. Taking the computer's over an
  // assumption still changes what is stored (the size becomes a fact), so it is always drawn.
  it('draws an assumption even when it reads the same as the computer’s value', async () => {
    const assumed9 = cyl({ sizeL: 9, sizeBasis: 'assumed' });
    const screen = await renderPage(onDive([assumed9]), { pending: fileWith([gasOnWatch({ sizeL: 9 })]) });
    expect(group(textIn(screen), SETTINGS())).toEqual([
      'The computer’s value is chosen. Tap yours to keep it.',
      'Size',
      '9 l',
      'computer',
      '9 l',
      'assumed',
    ]);
  });

  // Controller ruling: refusals are keyed by gas, so a refusal made against one cylinder must not
  // follow the gas to another — "keep your 15 l" would become "leave the new cylinder empty".
  it('forgets what was refused for a gas once that gas is paired elsewhere', async () => {
    const screen = await renderPage(fifteen(), { pending: fileWith([gasOnWatch({ sizeL: 12 })]) });
    await press(screen, pillLabel('Size', '15 l', 'yoursWord'));
    await press(screen, pairingRow('Gas 1 · Air', 'Back gas · 15 l'));
    await press(screen, 'Add as a new cylinder');

    expect(isSelected(screen, pillLabel('Deco · size', '12 l', 'computer'))).toBe(true);
    expect(isSelected(screen, pillLabel('Deco · size', 'Leave empty'))).toBe(false);
    const patch = await savedPatch(screen);
    expect(patch.tanks).toHaveLength(2);
    expect(patch.tanks[0]).toMatchObject({ role: 'back', sizeL: 15, startBar: 200, endBar: 50 });
    expect(patch.tanks[1]).toMatchObject({ role: 'deco', sizeL: 12, o2Pct: 21 });
  });

  // Review ruling R12: a new cylinder that would hold nothing is not added — and its rows stay,
  // named as they were, so the diver can take a setting back.
  it('adds no cylinder whose every setting is left empty, and keeps its rows to take one back', async () => {
    const screen = await renderPage(onDive([cyl({ sizeL: 15, startBar: 200, endBar: 50 })]), {
      pending: fileWith([gasOnWatch({ sizeL: 12 }), gasOnWatch({ role: 'deco', o2Pct: 50, sizeL: 7 })]),
    });
    await press(screen, pairingRow('Gas 2 · EAN50', "Don't use"));
    await press(screen, 'Add as a new cylinder');
    await press(screen, pillLabel('Deco · size', 'Leave empty'));
    await press(screen, pillLabel('Deco · gas', 'Leave empty'));

    expect(isSelected(screen, pillLabel('Back gas · size', '12 l', 'computer'))).toBe(true);
    expect(isSelected(screen, pillLabel('Deco · size', 'Leave empty'))).toBe(true);
    expect(isSelected(screen, pillLabel('Deco · gas', 'Leave empty'))).toBe(true);
    expect(group(textIn(screen), GAS())?.slice(-3)).toEqual(['Gas 2 · EAN50', '→', 'Add as a new cylinder']);
    await press(screen, pillLabel('Deco · size', '7 l', 'computer'));
    await press(screen, pillLabel('Deco · size', 'Leave empty'));

    const patch = await savedPatch(screen);
    expect(patch.tanks).toHaveLength(1);
    expect(patch.tanks[0]).toMatchObject({ role: 'back', sizeL: 12, startBar: 200, endBar: 50 });
  });

  // Controller ruling R6: a sync pull that changes the dive's cylinders under the page would leave
  // each gas pointing at an index that is now another cylinder.
  it('proposes the pairing again, and forgets the refusals, when the dive’s cylinders change under the page', async () => {
    const back = cyl({ sizeL: 15, startBar: 200, endBar: 50 });
    const screen = await renderPage(onDive([back]), { pending: fileWith([gasOnWatch({ sizeL: 12 })]) });
    await press(screen, pillLabel('Size', '15 l', 'yoursWord'));

    const deco = cyl({ role: 'deco', sizeL: 7, o2Pct: 50 });
    stubDives([onDive([deco, back])], [['target', 131]]);
    await screen.rerender(<AddProfileScreen diveId="target" token={TOKEN} />);

    expect(group(textIn(screen), GAS())?.slice(0, 3)).toEqual(['Gas 1 · Air', '→', 'Back gas · 15 l']);
    expect(isSelected(screen, pillLabel('Back gas · size', '12 l', 'computer'))).toBe(true);
    const patch = await savedPatch(screen);
    expect(patch.tanks[0]).toEqual(deco);
    expect(patch.tanks[1]).toMatchObject({ role: 'back', sizeL: 12 });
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

  // Review ruling R10: the dive is written before its samples, so a samples write that fails
  // leaves the file's identity on the dive. The page then reads as the same file again — the
  // writer only completes the profile from there, and pills it would ignore must not be offered.
  it('reads as the same file again once a failed write has left the file on the dive', async () => {
    mockAttach.mockRejectedValueOnce(new Error('disk full'));
    const screen = await renderPage(target);
    await press(screen, SAVE());
    const written = mockAttach.mock.calls[0][2].patch;
    stubDives([{ ...target, ...written }], [['target', 131]]);
    await screen.rerender(<AddProfileScreen diveId="target" token={TOKEN} />);

    const lines = textIn(screen);
    expect(lines).toContain(t('group.profile'));
    expect(lines).toContain(t('addProfile.already'));
    expect(lines).not.toContain(t('addProfile.stays'));
    for (const title of [CHANGES(), FILLS(), GAS(), SETTINGS()]) expect(group(lines, title)).toBeNull();

    await press(screen, SAVE());
    expect(mockAttach).toHaveBeenLastCalledWith(db, 'target', {
      source: SOURCE,
      importId: IMPORTED.importId,
      patch: null,
      series: IMPORTED.series,
    });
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
    // *Show dive #47* replaces this page rather than stacking the holder over it: a page left
    // mounted underneath would later pop the holder's page (its back) or alert from behind it.
    notice.action.onPress();
    expect(mockReplace).toHaveBeenCalledWith('/dive/d47');
    expect(mockPush).not.toHaveBeenCalled();
    // Once replaced the page has left: the dive deleted after that raises nothing and pops nothing.
    stubDives([held], [['d47', 47]]);
    await screen.rerender(<AddProfileScreen diveId="target" token={TOKEN} />);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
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

  // Review ruling R11: a dive deleted on another device while the page is open. The page has
  // nothing left to show, so it says why and leaves, as a save that found the dive gone does.
  describe('when the dive is deleted under the page', () => {
    const target = dive({ id: 'target', date: AS_FILE.date, maxDepthM: 25 });
    const GONE = { title: 'This dive was deleted', body: 'Nothing was saved.' };

    async function deleteUnder(screen: RenderResult) {
      stubDives([], []);
      await screen.rerender(<AddProfileScreen diveId="target" token={TOKEN} />);
    }

    it('says so once and leaves', async () => {
      const screen = await renderPage(target);
      await deleteUnder(screen);
      expect(mockNotify).toHaveBeenCalledTimes(1);
      expect(mockNotify.mock.calls[0][0]).toMatchObject(GONE);
      expect(mockBack).toHaveBeenCalledTimes(1);
      await deleteUnder(screen);
      expect(mockNotify).toHaveBeenCalledTimes(1);
      expect(mockBack).toHaveBeenCalledTimes(1);
      expect(mockAttach).not.toHaveBeenCalled();
    });

    it('waits for the dives read to answer before deciding the dive is gone', async () => {
      stubDives([], [], { resolved: false });
      mockPending.mockReturnValue(entry());
      await render(<AddProfileScreen diveId="target" token={TOKEN} />);
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockBack).not.toHaveBeenCalled();
    });

    // `resolved` is also true for a read that failed, whose empty list says nothing about the dive.
    it('does not call a failed dives read a deletion', async () => {
      stubDives([], [], { error: new Error('database is locked') });
      mockPending.mockReturnValue(entry());
      await render(<AddProfileScreen diveId="target" token={TOKEN} />);
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockBack).not.toHaveBeenCalled();
    });

    it('says nothing once the page has been left', async () => {
      const screen = await renderPage(target);
      await press(screen, t('back.cancelLabel'));
      await deleteUnder(screen);
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockBack).toHaveBeenCalledTimes(1);
    });

    it('leaves it to the save while one is out', async () => {
      const write = deferred<unknown>();
      mockAttach.mockReturnValue(write.promise);
      const screen = await renderPage(target);
      await press(screen, SAVE());
      await deleteUnder(screen);
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockBack).not.toHaveBeenCalled();

      await act(async () => write.resolve({ written: false, refusal: { kind: 'gone' } }));
      expect(mockNotify).toHaveBeenCalledTimes(1);
      expect(mockNotify.mock.calls[0][0]).toMatchObject(GONE);
      expect(mockBack).toHaveBeenCalledTimes(1);
      await deleteUnder(screen);
      expect(mockNotify).toHaveBeenCalledTimes(1);
      expect(mockBack).toHaveBeenCalledTimes(1);
    });

    it('says so when a save that failed hands the page back with the dive gone', async () => {
      const write = deferred<unknown>();
      mockAttach.mockReturnValue(write.promise);
      const screen = await renderPage(target);
      await press(screen, SAVE());
      await deleteUnder(screen);
      await act(async () => write.reject(new Error('disk full')));
      expect(mockNotify).toHaveBeenCalledTimes(1);
      expect(mockNotify.mock.calls[0][0]).toMatchObject(GONE);
      expect(mockBack).toHaveBeenCalledTimes(1);
    });
  });

  it('forgets the file when the page closes', async () => {
    const screen = await renderPage(dive({ id: 'target', date: AS_FILE.date }));
    expect(mockForget).not.toHaveBeenCalled();
    await screen.unmount();
    expect(mockForget).toHaveBeenCalledWith(TOKEN);
  });
});
