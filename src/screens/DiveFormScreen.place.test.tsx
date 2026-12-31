// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason DiveFormScreen.test.tsx's own preamble documents.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { router, useFocusEffect, usePreventRemove } from 'expo-router';

import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { getDiveCenter, getDiveSite } from '../db/catalogue';
import { createDive } from '../db/dives';
import { useDiveCenter } from '../db/useDiveCenter';
import { useDives } from '../db/useDives';
import { useDiveSite } from '../db/useDiveSite';
import { dive } from '../domain/diveFixture';
import { ENTRY_VALUES, SALINITY_VALUES, WATER_BODY_VALUES, type Dive, type DiveCenter, type DiveSite } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import type { PressedPlace } from '../navigation/logDiveLink';
import { openPlacePicker, type PlacePick, type PlacePickRequest } from '../navigation/placePick';
import { publicCentre, publicSite } from '../testing/livePlaces';
import DiveFormScreen from './DiveFormScreen';

/*
 * **A dive logged from a place** (#157): the form opened with a site or a centre already in it. The
 * place is part of the form's seed, beside carry-over, so what is tested here is what the seed holds,
 * which rows wear the return mark, and that a gesture of the diver's outranks both. How the place is
 * read is `usePlaceToLog.test.ts`'s, and the far rule `logFromPlace.test.ts`'s.
 */

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../db/useOpenFormGroups', () => ({ useOpenFormGroups: jest.fn(() => ({ remembered: {}, resolved: true })) }));
jest.mock('../db/settings', () => ({ ...jest.requireActual('../db/settings'), setOpenFormGroups: jest.fn(() => Promise.resolve()) }));
jest.mock('../db/dives', () => ({ createDive: jest.fn(), updateDive: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn(() => ({ session: null, resolved: true })) }));
jest.mock('../db/catalogue', () => ({ getDiveSite: jest.fn(), getDiveCenter: jest.fn() }));
jest.mock('../navigation/placePick', () => ({ openPlacePicker: jest.fn() }));
jest.mock('../db/useDiveSite', () => ({ useDiveSite: jest.fn() }));
jest.mock('../db/useDiveCenter', () => ({ useDiveCenter: jest.fn() }));
jest.mock('../db/useGearItems', () => ({ useGearItems: jest.fn(() => ({ items: [], resolved: true, error: undefined })) }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  useNavigation: jest.fn(() => ({ dispatch: jest.fn(), setOptions: jest.fn() })),
  // What the form hands the guard is what says whether leaving would ask (`asksOnLeaving`).
  usePreventRemove: jest.fn(() => () => {}),
  useFocusEffect: jest.fn(),
}));

const mockUseDives = useDives as jest.Mock;
const mockCreate = createDive as jest.Mock;
const mockDownload = useCatalogueDownload as jest.Mock;
const mockGetSite = getDiveSite as jest.Mock;
const mockGetCenter = getDiveCenter as jest.Mock;
const mockUseDiveSite = useDiveSite as jest.Mock;
const mockUseDiveCenter = useDiveCenter as jest.Mock;
const mockOpenPicker = openPlacePicker as jest.Mock;

// ---- The places ----------------------------------------------------------------------------
// On the equator, where a degree is 111 km: Silfra and Aqua are 89 km from Blue Hole; Far Rock, Far
// Reef and Far Divers 222 km.

const blueHole = publicSite({ id: 's-blue', name: 'Blue Hole', latitude: 0, longitude: 0, entry: ['boat'], salinity: 'salt', waterBody: 'ocean' });
const silent = publicSite({ id: 's-silent', name: 'Quiet Reef', latitude: 0, longitude: 0 });
const twoWays = publicSite({ id: 's-two', name: 'Two Ways', latitude: 0, longitude: 0, entry: ['shore', 'boat'], waterBody: 'river' });
// Its salinity is not what a lake's would be.
const saltLake = publicSite({ id: 's-lake', name: 'Salt Lake', latitude: 0, longitude: 0, waterBody: 'lake', salinity: 'salt' });
const silfra = publicSite({ id: 's-silfra', name: 'Silfra', latitude: 0, longitude: 0.8 });
const farRock = publicSite({ id: 's-far', name: 'Far Rock', latitude: 0, longitude: 2 });
const farReef = publicSite({ id: 's-reef', name: 'Far Reef', latitude: 0, longitude: 2 });
const blueDivers = publicCentre({ id: 'c-blue', name: 'Blue Divers', latitude: 0, longitude: 0 });
const aqua = publicCentre({ id: 'c-aqua', name: 'Aqua', latitude: 0, longitude: 0.8 });
const farDivers = publicCentre({ id: 'c-far', name: 'Far Divers', latitude: 0, longitude: 2 });

const SITES: Record<string, DiveSite> = Object.fromEntries([blueHole, silent, twoWays, saltLake, silfra, farRock, farReef].map((s) => [s.id, s]));
const CENTRES: Record<string, DiveCenter> = Object.fromEntries([blueDivers, aqua, farDivers].map((c) => [c.id, c]));

const SITE = (id: string): PressedPlace => ({ kind: 'site', id });
const CENTRE = (id: string): PressedPlace => ({ kind: 'center', id });

/** The last dive: 89 km away, from the shore of a freshwater lake, with a buddy. */
const nearDive = (over: Partial<Dive> = {}) =>
  dive({
    id: 'last',
    date: '2026-08-20',
    siteId: 's-silfra', siteName: 'Silfra',
    centerId: 'c-aqua', centerName: 'Aqua',
    entry: 'shore', salinity: 'fresh', waterBody: 'lake',
    buddy: 'Jana',
    ...over,
  });
const farDive = (over: Partial<Dive> = {}) =>
  nearDive({ siteId: 's-far', siteName: 'Far Rock', centerId: 'c-far', centerName: 'Far Divers', ...over });

function stubDives(dives: Dive[], resolved = true) {
  mockUseDives.mockImplementation(() => ({
    dives: [...dives],
    numbers: new Map(dives.map((d, index) => [d.id, dives.length - index])),
    error: undefined,
    resolved,
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  stubDives([nearDive()]);
  mockDownload.mockReturnValue('done');
  mockGetSite.mockImplementation(async (_db: unknown, id: string) => SITES[id] ?? null);
  mockGetCenter.mockImplementation(async (_db: unknown, id: string) => CENTRES[id] ?? null);
  mockUseDiveSite.mockImplementation((id: string | null) => (id === null ? null : (SITES[id] ?? null)));
  mockUseDiveCenter.mockImplementation((id: string | null) => (id === null ? null : (CENTRES[id] ?? null)));
  mockCreate.mockResolvedValue(dive());
});

// ---- Reading the form ----------------------------------------------------------------------

const settle = () => act(async () => {});

/** The form as it stands once the place has landed. */
async function open(from: PressedPlace): Promise<RenderResult> {
  const t = await render(<DiveFormScreen mode="create" from={from} />);
  await settle();
  return t;
}

const buttonsOf = (t: RenderResult) => (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []);
const said = (n: { props?: Record<string, unknown> } | undefined) => String(n?.props?.accessibilityLabel ?? '');
const button = (t: RenderResult, label: string) => {
  const found = buttonsOf(t).find((n) => said(n) === label);
  if (!found) throw new Error(`no control says ${label}`);
  return found;
};
const textIn = (t: RenderResult) =>
  (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).flatMap((n) => n.children).filter((c): c is string => typeof c === 'string');

/** What a row says for itself after its name: *Silfra, carried*, *Not set*. */
const row = (t: RenderResult, label: string) => said(buttonsOf(t).find((n) => said(n).startsWith(`${label}: `))).slice(`${label}: `.length);

/** A group opened, if it is not already: its header says its title and, folded, what is in it. */
async function openGroup(t: RenderResult, title: string) {
  const header = buttonsOf(t).find((n) => said(n).includes(title));
  if (!header) throw new Error(`no ${title} header`);
  if (header.props?.accessibilityState?.expanded !== true) await fireEvent.press(header);
}
const openWater = (t: RenderResult) => openGroup(t, 'Water & entry');
const openPeople = (t: RenderResult) => openGroup(t, 'People');

const chipsOf = (t: RenderResult, label: string) => buttonsOf(t).filter((n) => said(n).startsWith(`${label}: `));
const pressChip = async (t: RenderResult, label: string, index: number) => {
  const chip = chipsOf(t, label)[index];
  if (!chip) throw new Error(`no ${label} chip ${index}`);
  await fireEvent.press(chip);
};
/** A group of chips: the chosen value, and `↵` when it is marked as the last dive's. */
function chosen(t: RenderResult, label: string, values: readonly string[]): string {
  const value = values.find((_value, index) => chipsOf(t, label)[index]?.props?.accessibilityState?.selected === true) ?? 'none';
  return buttonsOf(t).some((n) => said(n) === `Clear carried ${label}`) ? `${value} ↵` : value;
}
const waterOf = (t: RenderResult) => ({
  entry: chosen(t, 'Entry', ENTRY_VALUES),
  salinity: chosen(t, 'Salinity', SALINITY_VALUES),
  waterBody: chosen(t, 'Water body', WATER_BODY_VALUES),
});

async function pick(t: RenderResult, label: 'Site' | 'Centre', answer: PlacePick | null) {
  const found = buttonsOf(t).find((n) => said(n).startsWith(`${label}: `));
  const before = mockOpenPicker.mock.calls.length;
  await fireEvent.press(found!);
  const request = mockOpenPicker.mock.calls[before]?.[0] as PlacePickRequest;
  await act(async () => (answer === null ? request.onClear() : request.onPick(answer)));
  // The picker closes, and the form is the focused screen again.
  const effects = new Set((useFocusEffect as jest.Mock).mock.calls.map(([effect]) => effect as () => void));
  await act(async () => effects.forEach((effect) => effect()));
  await settle();
}

const buddyInput = (t: RenderResult) =>
  (t.root ? t.root.queryAll((n) => n.type === 'TextInput') : []).find((n) => said(n).startsWith('Buddy'));

/** Another dive lands while the form is open, as a sync brings one. */
async function landing(t: RenderResult, from: PressedPlace, newer: Dive) {
  stubDives([newer, nearDive()]);
  await t.rerender(<DiveFormScreen mode="create" from={from} />);
  await settle();
}
const newer = (over: Partial<Dive> = {}) => nearDive({ id: 'newer', date: '2026-08-21', buddy: 'Ondra', ...over });

const asksOnLeaving = () => (usePreventRemove as jest.Mock).mock.calls.at(-1)?.[0] as boolean;

async function save(t: RenderResult): Promise<Record<string, unknown>> {
  await fireEvent.press(button(t, 'Save dive'));
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  return mockCreate.mock.calls[0]![1] as Record<string, unknown>;
}

// ---- The place, and the other one ----------------------------------------------------------

describe('the place it was opened from', () => {
  it('is the dive’s site, with the last dive’s centre carried beside it', async () => {
    const t = await open(SITE('s-blue'));
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Aqua, carried');
  });

  it('is the dive’s centre, with the last dive’s site carried beside it', async () => {
    const t = await open(CENTRE('c-blue'));
    expect(row(t, 'Centre')).toBe('Blue Divers');
    expect(row(t, 'Site')).toBe('Silfra, carried');
  });

  it('wears no mark even when the last dive was there too', async () => {
    const t = await open(SITE('s-silfra'));
    expect(row(t, 'Site')).toBe('Silfra');
    expect(row(t, 'Centre')).toBe('Aqua, carried');
  });

  it('leaves the other place out from more than 100 km away, and carries the rest', async () => {
    stubDives([farDive()]);
    const fromSite = await open(SITE('s-silent'));
    expect(row(fromSite, 'Centre')).toBe('Not set');
    await openPeople(fromSite);
    expect(buddyInput(fromSite)?.props?.value).toBe('Jana');
    await cleanup();

    const fromCentre = await open(CENTRE('c-blue'));
    expect(row(fromCentre, 'Site')).toBe('Not set');
    await openWater(fromCentre);
    expect(waterOf(fromCentre)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('stands alone on a diver’s first dive', async () => {
    stubDives([]);
    const t = await open(SITE('s-blue'));
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Not set');
    expect(textIn(t).join(' ')).not.toContain('Carried from');
  });

  it('is what + gives when this phone does not hold it', async () => {
    const t = await open(SITE('s-gone'));
    expect(row(t, 'Site')).toBe('Silfra, carried');
    expect(row(t, 'Centre')).toBe('Aqua, carried');
  });
});

// ---- A place that is still on its way ------------------------------------------------------

/*
 * **The first download is running and the place is not here yet** (#181): *Log a dive here* on the
 * website leads to a browser that has never opened the app. The row says so where the name will be, and
 * the rest of the form is the diver's meanwhile.
 */
describe('the place it was opened from, while the catalogue is on its way', () => {
  const HELD = { ...SITES };
  /** The catalogue as it is before the place came: nothing of it is here. */
  const nothingYet = (download: 'running' | 'failed' = 'running') => {
    mockDownload.mockReturnValue(download);
    mockGetSite.mockResolvedValue(null);
    mockGetCenter.mockResolvedValue(null);
  };
  const allHere = async (t: RenderResult, from: PressedPlace) => {
    mockDownload.mockReturnValue('done');
    mockGetSite.mockImplementation(async (_db: unknown, id: string) => HELD[id] ?? null);
    mockGetCenter.mockImplementation(async (_db: unknown, id: string) => CENTRES[id] ?? null);
    await t.rerender(<DiveFormScreen mode="create" from={from} />);
    await settle();
  };
  const depth = (t: RenderResult) => (t.root ? t.root.queryAll((n) => n.type === 'TextInput') : []).find((n) => said(n).startsWith('Max depth'));

  it.each([
    [SITE('s-blue'), 'Site', 'It fills in by itself.'],
    [CENTRE('c-blue'), 'Centre', 'It fills in by itself.'],
  ])('says so in its row, over the last dive’s own', async (from, label, note) => {
    nothingYet();
    const t = await open(from);
    // All of it in the label: a browser has no hints, and the label hides what is drawn inside.
    expect(row(t, label)).toBe(`Downloading… ${note}`);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Downloading…', note]));
  });

  it.each([
    [SITE('s-blue'), 'Site', 'Couldn’t download the dive sites just now. Ponor will try again on its own.'],
    [CENTRE('c-blue'), 'Centre', 'Couldn’t download the dive centres just now. Ponor will try again on its own.'],
  ])('says when the download failed', async (from, label, note) => {
    nothingYet('failed');
    const t = await open(from);
    expect(row(t, label)).toBe(`Not set. ${note}`);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Not set', note]));
  });

  it('says it of that row alone, and carries the other place meanwhile', async () => {
    nothingYet();
    const t = await open(SITE('s-blue'));
    expect(row(t, 'Centre')).toBe('Aqua, carried');
    expect(textIn(t).filter((text) => text === 'Downloading…')).toHaveLength(1);
  });

  it('fills in by itself, and a depth typed meanwhile stays', async () => {
    nothingYet();
    stubDives([]);
    const t = await open(SITE('s-blue'));
    await fireEvent.changeText(depth(t)!, '18.2');
    await allHere(t, SITE('s-blue'));
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(depth(t)?.props?.value).toBe('18.2');
    expect(textIn(t)).not.toContain('It fills in by itself.');
    expect(await save(t)).toMatchObject({ siteId: 's-blue', siteName: 'Blue Hole', maxDepthM: 18.2, entry: 'boat', waterBody: 'ocean' });
  });

  it('says it in Czech, each kind of place in its own gender', async () => {
    setActiveLanguage('cs');
    try {
      nothingYet();
      expect(row(await open(SITE('s-blue')), 'Lokalita')).toBe('Stahuje se… Doplní se sama.');
      await cleanup();
      expect(row(await open(CENTRE('c-blue')), 'Centrum')).toBe('Stahuje se… Doplní se samo.');
      await cleanup();
      nothingYet('failed');
      expect(row(await open(CENTRE('c-blue')), 'Centrum')).toBe('Nevyplněno. Centra se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.');
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });

  // Found in review: the place landed by resetting the whole form, which knows single fields a diver
  // changed and not that a cylinder was added, taken away or being typed into.
  describe('leaves the cylinders as the diver has them', () => {
    const openCylinder = async (t: RenderResult) => {
      await openGroup(t, 'Gas & cylinders');
      await fireEvent.press(buttonsOf(t).find((n) => said(n).startsWith('Cylinder: '))!);
    };
    const tanksIn = (written: Record<string, unknown>) => written.tanks as Record<string, unknown>[];
    const input = (t: RenderResult, label: string) => (t.root ? t.root.queryAll((n) => n.type === 'TextInput') : []).find((n) => said(n).startsWith(label));

    it('split into two sides', async () => {
      nothingYet();
      stubDives([]);
      const t = await open(SITE('s-blue'));
      await openCylinder(t);
      await pressChip(t, 'Configuration', 2);
      await allHere(t, SITE('s-blue'));
      expect(row(t, 'Site')).toBe('Blue Hole');
      expect(chipsOf(t, 'Configuration')[2]?.props?.accessibilityState?.selected).toBe(true);
      expect(tanksIn(await save(t)).map(({ role }) => role)).toEqual(['left', 'right']);
    });

    it('with one more', async () => {
      nothingYet();
      stubDives([]);
      const t = await open(SITE('s-blue'));
      await openGroup(t, 'Gas & cylinders');
      await fireEvent.press(buttonsOf(t).find((n) => said(n).includes('Add cylinder'))!);
      const before = buttonsOf(t).filter((n) => said(n).startsWith('Role: ')).length;
      expect(before).toBeGreaterThan(0);
      await allHere(t, SITE('s-blue'));
      expect(buttonsOf(t).filter((n) => said(n).startsWith('Role: '))).toHaveLength(before);
    });

    it('without the last dive’s deco, which was taken away', async () => {
      nothingYet();
      const back = { role: 'back', material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232, o2Pct: 21, hePct: null, startBar: null, endBar: null, sizeBasis: null } as const;
      const deco = { ...back, role: 'deco', material: 'alu', sizeL: 7, workingBar: 207, o2Pct: 50 } as const;
      stubDives([nearDive({ tanks: [back, deco] as unknown as Dive['tanks'] })]);
      const t = await open(SITE('s-blue'));
      await openGroup(t, 'Gas & cylinders');
      await fireEvent.press(buttonsOf(t).find((n) => said(n).startsWith('Deco: '))!);
      await fireEvent.press(buttonsOf(t).find((n) => said(n).startsWith('Remove'))!);
      expect(buttonsOf(t).some((n) => said(n).startsWith('Deco: '))).toBe(false);
      await allHere(t, SITE('s-blue'));
      expect(row(t, 'Site')).toBe('Blue Hole');
      expect(buttonsOf(t).some((n) => said(n).startsWith('Deco: '))).toBe(false);
      expect(tanksIn(await save(t)).map(({ role }) => role)).toEqual(['back']);
    });

    it('with their marks: one added after a carried one was taken away is not the last dive’s', async () => {
      nothingYet();
      const back = { role: 'back', material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232, o2Pct: 21, hePct: null, startBar: null, endBar: null, sizeBasis: null } as const;
      const deco = { ...back, role: 'deco', material: 'alu', sizeL: 7, workingBar: 207, o2Pct: 50 } as const;
      stubDives([nearDive({ tanks: [back, deco] as unknown as Dive['tanks'] })]);
      const t = await open(SITE('s-blue'));
      await openGroup(t, 'Gas & cylinders');
      await fireEvent.press(buttonsOf(t).find((n) => said(n).startsWith('Deco: '))!);
      await fireEvent.press(buttonsOf(t).find((n) => said(n).startsWith('Remove'))!);
      await fireEvent.press(buttonsOf(t).find((n) => said(n).includes('Add cylinder'))!);
      const marked = () => buttonsOf(t).map(said).filter((label) => /^Clear carried (Gas|Size)/.test(label));
      const before = marked();
      await allHere(t, SITE('s-blue'));
      expect(row(t, 'Site')).toBe('Blue Hole');
      expect(marked()).toEqual(before);
    });

    it('and the pressure being typed keeps its field', async () => {
      nothingYet();
      stubDives([]);
      const t = await open(SITE('s-blue'));
      await openGroup(t, 'Gas & cylinders');
      const typing = input(t, 'Start pressure')!;
      await fireEvent.changeText(typing, '20');
      await allHere(t, SITE('s-blue'));
      expect(row(t, 'Site')).toBe('Blue Hole');
      // The very one: another in its place would have taken the focus and the keyboard with it.
      expect(input(t, 'Start pressure') === typing).toBe(true);
      await fireEvent.changeText(typing, '200');
      expect(tanksIn(await save(t))[0]).toMatchObject({ startBar: 200 });
    });
  });

  it.each([
    ['lake', { entry: 'shore', salinity: 'salt', waterBody: 'lake' }],
    ['river', { salinity: 'fresh', waterBody: 'river' }],
  ] as const)('answers for its own water where the diver tapped only the water body: %s', async (tapped, written) => {
    nothingYet();
    stubDives([nearDive({ waterBody: 'ocean', salinity: 'salt' })]);
    const t = await open(SITE('s-lake'));
    await openWater(t);
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf(tapped));
    expect(waterOf(t)).toMatchObject({ salinity: 'fresh', waterBody: tapped });
    await allHere(t, SITE('s-lake'));
    expect(await save(t)).toMatchObject(written);
  });

  // Found in review: back at the last dive's own water the salinity is that dive's, and the diver chose none.
  it('answers for its own water where a tap brought the last dive’s salinity back', async () => {
    nothingYet();
    const t = await open(SITE('s-lake'));
    await openWater(t);
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));
    await allHere(t, SITE('s-lake'));
    expect(waterOf(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
    expect(await save(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
  });

  it('leaves a salinity the diver chose, whatever the site says', async () => {
    nothingYet();
    const t = await open(SITE('s-lake'));
    await openWater(t);
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));
    await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('salt'));
    await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('fresh'));
    await allHere(t, SITE('s-lake'));
    expect(await save(t)).toMatchObject({ salinity: 'fresh', waterBody: 'lake' });
  });

  it('asks nothing of a diver who leaves after it came, and what was typed is still theirs', async () => {
    nothingYet();
    const t = await open(SITE('s-blue'));
    await allHere(t, SITE('s-blue'));
    expect(asksOnLeaving()).toBe(false);
    await fireEvent.changeText(depth(t)!, '18.2');
    expect(asksOnLeaving()).toBe(true);
  });

  it('is followed by a newer dive as a form opened with it is', async () => {
    nothingYet();
    const t = await open(SITE('s-blue'));
    await allHere(t, SITE('s-blue'));
    await landing(t, SITE('s-blue'), newer({ centerId: null, centerName: null }));
    await openPeople(t);
    expect(buddyInput(t)?.props?.value).toBe('Ondra');
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Not set');
    expect(asksOnLeaving()).toBe(false);
  });

  // The seed is then what it was before the place was found missing, and the form is not.
  it('gives way to a newer dive with no site once it turned out not to exist', async () => {
    nothingYet();
    const t = await open(SITE('s-gone'));
    await allHere(t, SITE('s-gone'));
    expect(row(t, 'Site')).toBe('Silfra, carried');
    await landing(t, SITE('s-gone'), newer({ siteId: null, siteName: null, buddy: 'Jana' }));
    expect(row(t, 'Site')).toBe('Not set');
  });

  it('fills in a centre by itself, and is saved with it', async () => {
    nothingYet();
    stubDives([]);
    const t = await open(CENTRE('c-blue'));
    await allHere(t, CENTRE('c-blue'));
    expect(row(t, 'Centre')).toBe('Blue Divers');
    expect(asksOnLeaving()).toBe(false);
    expect(await save(t)).toMatchObject({ centerId: 'c-blue', centerName: 'Blue Divers' });
  });

  // The place came on an early page of the download, and where the last dive was on a later one.
  it('takes the last dive’s centre away once it is known to be far', async () => {
    nothingYet();
    mockGetSite.mockImplementation(async (_db: unknown, id: string) => (id === 's-blue' ? blueHole : null));
    stubDives([farDive()]);
    const t = await open(SITE('s-blue'));
    expect([row(t, 'Site'), row(t, 'Centre')]).toEqual(['Blue Hole', 'Far Divers, carried']);
    await allHere(t, SITE('s-blue'));
    expect([row(t, 'Site'), row(t, 'Centre')]).toEqual(['Blue Hole', 'Not set']);
    expect(asksOnLeaving()).toBe(false);
    expect(Object.keys(await save(t))).not.toContain('centerId');
  });

  it('leaves another site the diver picked meanwhile', async () => {
    nothingYet();
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    expect(row(t, 'Site')).toBe('Two Ways');
    expect(textIn(t)).not.toContain('It fills in by itself.');
    await allHere(t, SITE('s-blue'));
    expect(row(t, 'Site')).toBe('Two Ways');
    expect(await save(t)).toMatchObject({ siteId: 's-two', siteName: 'Two Ways' });
  });

  it('leaves the row empty for a diver who picked a site and cleared it', async () => {
    nothingYet();
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    await pick(t, 'Site', null);
    expect(row(t, 'Site')).toBe('Not set');
    expect(textIn(t)).not.toContain('It fills in by itself.');
    await allHere(t, SITE('s-blue'));
    expect(row(t, 'Site')).toBe('Not set');
  });

  it('is what + gives once all of it is here and the place is not in it', async () => {
    nothingYet();
    const t = await open(SITE('s-gone'));
    expect(row(t, 'Site')).toMatch(/^Downloading…/);
    await allHere(t, SITE('s-gone'));
    expect(row(t, 'Site')).toBe('Silfra, carried');
  });

  it('asks nothing of a diver who leaves before it came', async () => {
    nothingYet();
    await open(SITE('s-blue'));
    expect(asksOnLeaving()).toBe(false);
  });

  it('leads back to its page, which says the same', async () => {
    nothingYet();
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    const t = await open(SITE('s-blue'));
    await fireEvent.press(button(t, 'Leave without saving'));
    expect(router.replace).toHaveBeenCalledWith('/site/s-blue');
  });
});

// ---- What a site says about its own water --------------------------------------------------

describe('the water and entry', () => {
  it('are the site’s where it knows them, and wear no mark', async () => {
    const t = await open(SITE('s-blue'));
    await openWater(t);
    // The ocean hides its salinity row: it is salt.
    expect(waterOf(t)).toEqual({ entry: 'boat', salinity: 'none', waterBody: 'ocean' });
    expect(await save(t)).toMatchObject({ entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  it('are the last dive’s, marked, where the site says nothing', async () => {
    const t = await open(SITE('s-silent'));
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('take the salinity from the site’s own water, not from the last dive’s', async () => {
    stubDives([nearDive({ waterBody: 'ocean', salinity: 'salt' })]);
    const t = await open(SITE('s-two'));
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ salinity: 'fresh', waterBody: 'river' });
    expect(textIn(t)).toContain('from the water body');
    expect(await save(t)).toMatchObject({ salinity: 'fresh', waterBody: 'river' });
  });

  it('leave the entry to the last dive at a site with two ways in', async () => {
    const t = await open(SITE('s-two'));
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ entry: 'shore ↵', waterBody: 'river' });
  });

  it('go back to the last dive’s when the site is cleared', async () => {
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', null);
    expect(row(t, 'Site')).toBe('Not set');
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
    const written = await save(t);
    expect(written).toMatchObject({ entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
    expect(Object.keys(written)).not.toContain('siteId');
  });

  it('are the next site’s once another is picked', async () => {
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ entry: 'shore ↵', waterBody: 'river' });
  });

  it('follow a water body tapped at the site, whose own salinity is the first to answer', async () => {
    const t = await open(SITE('s-lake'));
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake ↵' });
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));
    expect(waterOf(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
    // At another site the salt lake no longer answers for a lake.
    await pick(t, 'Site', { id: 's-silent', name: 'Quiet Reef' });
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));
    expect(waterOf(t)).toMatchObject({ salinity: 'fresh ↵', waterBody: 'lake' });
  });
});

// ---- A newer dive, and the diver's own gestures --------------------------------------------

describe('when a newer dive lands under the open form', () => {
  it('keeps the place and its water, and carries the rest from the newer dive', async () => {
    const t = await open(SITE('s-blue'));
    await landing(t, SITE('s-blue'), newer({ centerId: null, centerName: null, entry: 'other', waterBody: 'river' }));
    await openPeople(t);
    expect(buddyInput(t)?.props?.value).toBe('Ondra');
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Not set');
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ entry: 'boat', waterBody: 'ocean' });
  });

  it('marks a row the newer dive agrees with the site on, as a form opened after it would', async () => {
    const t = await open(SITE('s-blue'));
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ entry: 'boat', waterBody: 'ocean' });
    await landing(t, SITE('s-blue'), newer({ entry: 'boat', salinity: 'salt', waterBody: 'ocean' }));
    expect(waterOf(t)).toMatchObject({ entry: 'boat ↵', waterBody: 'ocean ↵' });
  });

  it('takes the other place away when the newer dive is far, and brings it back from a near one', async () => {
    const t = await open(SITE('s-blue'));
    await landing(t, SITE('s-blue'), farDive({ id: 'newer', date: '2026-08-21' }));
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Not set');
    await landing(t, SITE('s-blue'), newer({ id: 'newest' }));
    expect(row(t, 'Centre')).toBe('Aqua, carried');
  });

  // A far last dive leaves the other row empty, so the clear writes what the seed already holds.
  it.each([
    { from: SITE('s-blue'), other: 'Centre', id: 'centerId', chosen: { id: 'c-blue', name: 'Blue Divers' } },
    { from: CENTRE('c-blue'), other: 'Site', id: 'siteId', chosen: { id: 's-two', name: 'Two Ways' } },
  ] as const)('leaves $other empty when the diver picked one and cleared it', async ({ from, other, id, chosen }) => {
    stubDives([farDive()]);
    const t = await open(from);
    expect(row(t, other)).toBe('Not set');
    await pick(t, other, chosen);
    await pick(t, other, null);
    await landing(t, from, newer());
    expect(row(t, other)).toBe('Not set');
    expect(Object.keys(await save(t))).not.toContain(id);
  });

  it('does not bring the place back over the one the diver chose, or over none', async () => {
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    await landing(t, SITE('s-blue'), newer());
    expect(row(t, 'Site')).toBe('Two Ways');
    // Its two ways in left the entry to the last dive, and the mark still says so.
    await openWater(t);
    expect(waterOf(t)).toMatchObject({ entry: 'shore ↵', waterBody: 'river' });
    expect(await save(t)).toMatchObject({ siteId: 's-two', siteName: 'Two Ways', waterBody: 'river' });
    await cleanup();
    mockCreate.mockClear();

    stubDives([nearDive()]);
    const emptied = await open(SITE('s-blue'));
    await pick(emptied, 'Site', null);
    await landing(emptied, SITE('s-blue'), newer());
    expect(row(emptied, 'Site')).toBe('Not set');
    expect(Object.keys(await save(emptied))).not.toContain('siteId');
  });

  // The pick writes what the seed already holds, which react-hook-form records as no change at all.
  it('keeps the pair whole when the diver picked the same place again', async () => {
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-blue', name: 'Blue Hole' });
    await landing(t, SITE('s-blue'), newer());
    expect(await save(t)).toMatchObject({ siteId: 's-blue', siteName: 'Blue Hole', entry: 'boat', waterBody: 'ocean' });
  });

  it('leaves what the place says nothing of to the newer dive, though the diver picked it again', async () => {
    const t = await open(SITE('s-silent'));
    await pick(t, 'Site', { id: 's-silent', name: 'Quiet Reef' });
    await landing(t, SITE('s-silent'), newer({ entry: 'boat', waterBody: 'river' }));
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'boat ↵', salinity: 'fresh ↵', waterBody: 'river ↵' });
  });

  it('keeps the next site’s own water, and says whose the rest is', async () => {
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    await landing(t, SITE('s-blue'), newer({ entry: 'other', waterBody: 'ocean', salinity: 'salt' }));
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'other ↵', salinity: 'fresh', waterBody: 'river' });
    expect(await save(t)).toMatchObject({ siteId: 's-two', entry: 'other', salinity: 'fresh', waterBody: 'river' });
  });

  // The place stays in the seed, and its water does not: the dive is somewhere else by then.
  it.each([
    { how: 'another that says nothing was picked', next: { id: 's-silent', name: 'Quiet Reef' }, again: false },
    { how: 'it was cleared', next: null, again: false },
    { how: 'it was picked again and cleared', next: null, again: true },
  ])('lets the place’s own water go once $how', async ({ next, again }) => {
    // The last dive said what the place says, so the pick writes nothing the form would record.
    stubDives([nearDive({ entry: 'boat', waterBody: 'ocean', salinity: 'salt' })]);
    const t = await open(SITE('s-blue'));
    if (again) await pick(t, 'Site', { id: 's-blue', name: 'Blue Hole' });
    await pick(t, 'Site', next);
    await landing(t, SITE('s-blue'), newer());
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('lets a place picked again go whole when it is cleared after a newer dive landed', async () => {
    stubDives([nearDive({ entry: 'boat', waterBody: 'ocean', salinity: 'salt' })]);
    const t = await open(SITE('s-lake'));
    await pick(t, 'Site', { id: 's-lake', name: 'Salt Lake' });
    await landing(t, SITE('s-lake'), newer());
    await pick(t, 'Site', null);
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('keeps the water and salinity of one dive together when the place gave way to a silent one', async () => {
    stubDives([nearDive({ salinity: 'salt' })]);
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-silent', name: 'Quiet Reef' });
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'salt ↵', waterBody: 'lake ↵' });
    await landing(t, SITE('s-blue'), newer({ waterBody: 'river' }));
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'river ↵' });
  });

  it('says whose the salinity is the same way, picked again or not', async () => {
    stubDives([nearDive({ salinity: 'salt' })]);
    const t = await open(SITE('s-two'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    await landing(t, SITE('s-two'), newer({ waterBody: 'river', salinity: 'salt' }));
    await openWater(t);
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'salt ↵', waterBody: 'river ↵' });
    expect(textIn(t)).not.toContain('from the water body');
  });

  it('keeps the place even if this phone no longer holds it by then', async () => {
    const t = await open(SITE('s-blue'));
    mockGetSite.mockImplementation(async (_db: unknown, id: string) => (id === 's-blue' ? null : (SITES[id] ?? null)));
    // Another centre than the last dive's, so the places are read again.
    await landing(t, SITE('s-blue'), newer({ centerId: 'c-blue', centerName: 'Blue Divers' }));
    expect(row(t, 'Centre')).toBe('Blue Divers, carried');
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(await save(t)).toMatchObject({ siteId: 's-blue', siteName: 'Blue Hole', entry: 'boat', waterBody: 'ocean' });
  });

  it('does not carry a far dive’s centre when the place went in the same sync', async () => {
    stubDives([farDive()]);
    const t = await open(SITE('s-blue'));
    expect(row(t, 'Centre')).toBe('Not set');
    mockGetSite.mockImplementation(async (_db: unknown, id: string) => (id === 's-blue' ? null : (SITES[id] ?? null)));
    // Another site than the last dive's, as far away, so the places are read again.
    await landing(t, SITE('s-blue'), farDive({ id: 'newer', date: '2026-08-21', siteId: 's-reef', siteName: 'Far Reef' }));
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Not set');
    const written = await save(t);
    expect(written).toMatchObject({ siteId: 's-blue', siteName: 'Blue Hole' });
    expect(Object.keys(written)).not.toContain('centerId');
  });

  it('keeps the salinity a tapped water body brought, and what it says of itself', async () => {
    const t = await open(SITE('s-lake'));
    await openWater(t);
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
    expect(textIn(t)).toContain('from the water body');
    await landing(t, SITE('s-lake'), newer());
    expect(waterOf(t)).toMatchObject({ salinity: 'fresh', waterBody: 'river' });
    expect(textIn(t)).toContain('from the water body');
  });

  it('keeps a row the diver set at the site, even once the site is cleared', async () => {
    const t = await open(SITE('s-blue'));
    await openWater(t);
    await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('shore'));
    await landing(t, SITE('s-blue'), newer({ entry: 'other' }));
    expect(waterOf(t)).toMatchObject({ entry: 'shore', waterBody: 'ocean' });
    await pick(t, 'Site', null);
    expect(waterOf(t)).toMatchObject({ entry: 'shore', waterBody: 'lake ↵' });
  });
});

describe('before the place has landed', () => {
  /** The place's own read held back, as on a slow phone. */
  async function openWaiting(from: PressedPlace) {
    let land: () => void = () => {};
    mockGetSite.mockImplementation(async (_db: unknown, id: string) => {
      if (id === from.id) await new Promise<void>((resolve) => (land = resolve));
      return SITES[id] ?? null;
    });
    const t = await open(from);
    return { t, land: () => act(async () => land()) };
  }

  it('shows neither place yet, rather than the last dive’s site for a moment', async () => {
    const { t, land } = await openWaiting(SITE('s-blue'));
    expect(row(t, 'Site')).toBe('Not set');
    await land();
    expect(row(t, 'Site')).toBe('Blue Hole');
    expect(row(t, 'Centre')).toBe('Aqua, carried');
  });

  it('keeps what the diver typed meanwhile', async () => {
    const { t, land } = await openWaiting(SITE('s-blue'));
    await openPeople(t);
    await fireEvent.changeText(buddyInput(t)!, 'Karel');
    await land();
    expect(buddyInput(t)?.props?.value).toBe('Karel');
    expect(row(t, 'Site')).toBe('Blue Hole');
  });

  it('keeps the site the diver picked meanwhile, with its own water', async () => {
    const { t, land } = await openWaiting(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-two', name: 'Two Ways' });
    await land();
    expect(await save(t)).toMatchObject({ siteId: 's-two', siteName: 'Two Ways', waterBody: 'river', centerId: 'c-aqua' });
  });

  it('leaves its water out too, when the site picked meanwhile says nothing of its own', async () => {
    const { t, land } = await openWaiting(SITE('s-blue'));
    await pick(t, 'Site', { id: 's-silent', name: 'Quiet Reef' });
    await land();
    await openWater(t);
    expect(row(t, 'Site')).toBe('Quiet Reef');
    expect(waterOf(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });
});

// ---- Leaving, and saving -------------------------------------------------------------------

describe('the way out', () => {
  it('asks nothing of a form the diver has not touched, and asks once they have', async () => {
    const t = await open(SITE('s-blue'));
    expect(asksOnLeaving()).toBe(false);
    await openPeople(t);
    await fireEvent.changeText(buddyInput(t)!, 'Karel');
    expect(asksOnLeaving()).toBe(true);
  });

  it('asks after the site was cleared', async () => {
    const t = await open(SITE('s-blue'));
    await pick(t, 'Site', null);
    expect(asksOnLeaving()).toBe(true);
  });

  it('goes back to where it was opened from, on Cancel and after Save', async () => {
    const t = await open(SITE('s-blue'));
    await fireEvent.press(button(t, 'Leave without saving'));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(await save(t)).toMatchObject({ siteId: 's-blue', siteName: 'Blue Hole', centerId: 'c-aqua', centerName: 'Aqua' });
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(2));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['a site’s page', SITE('s-blue'), '/site/s-blue'],
    ['a centre’s page', CENTRE('c-blue'), '/center/c-blue'],
    ['the logbook, for a place this phone does not hold', SITE('s-gone'), '/'],
  ])('lands on %s with nothing beneath it', async (_where, from, path) => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    const t = await open(from);
    await fireEvent.press(button(t, 'Leave without saving'));
    expect(router.replace).toHaveBeenLastCalledWith(path);
    await save(t);
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(2));
    expect(router.replace).toHaveBeenLastCalledWith(path);
  });
});

it('reads the same in Czech', async () => {
  stubDives([farDive()]);
  setActiveLanguage('cs');
  try {
    const t = await open(SITE('s-blue'));
    expect(row(t, 'Lokalita')).toBe('Blue Hole');
    expect(row(t, 'Centrum')).toBe('Nevyplněno');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});
