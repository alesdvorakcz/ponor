import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';

import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { searchCenters } from '../cloud/searchCenters';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { applyPulledDiveCenters } from '../db/catalogue';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDives, type DiveListState } from '../db/useDives';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable } from '../domain/logbook';
import { type Dive, type DiveCenter } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { unnamedCenter } from '../format/display';
import { LIVE_SEARCH_DELAY_MS } from '../hooks/useCatalogueSupplement';
import { countedLogbook } from '../testing/countedLogbook';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { makeStyles } from '../theme/styles';
import DiveCentersScreen from './DiveCentersScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
}));
// How the first download is going, and the engine the notice asks: each has a suite of its own.
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
// The two halves of the online supplement, mocked at their own seams: the RPC client (whose own
// suite proves what it asks and what it refuses) and the catalogue write (whose rule —
// `applyPulledRows`, clean and only where it may safely replace — is db/dirty.ts's). What is
// left for this file to state is that this screen wires the one to the other.
jest.mock('../cloud/searchCenters', () => ({ searchCenters: jest.fn(async () => []) }));
jest.mock('../db/catalogue', () => ({ applyPulledDiveCenters: jest.fn(async () => []) }));
// `db/client` is a native module (expo-sqlite) and `cloud/supabase` builds a real client with a
// token-refresh timer; neither is anything this screen decides, and both are only ever handed on
// to the two mocks above.
jest.mock('../db/client', () => ({ db: {} }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: false, missing: [] } }));

const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockDownload = useCatalogueDownload as jest.MockedFunction<typeof useCatalogueDownload>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockSearchCenters = searchCenters as jest.MockedFunction<typeof searchCenters>;
const mockApply = applyPulledDiveCenters as jest.MockedFunction<typeof applyPulledDiveCenters>;

/** A centre in the shape M2o writes: a name and nothing else (§2.3). Everything richer is opted
 * into by the test that is about it. */
let seq = 0;
const centre = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: `c${String(seq++)}`,
  name: 'Ponorka',
  country: null,
  latitude: null,
  longitude: null,
  website: null,
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  siteIds: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

function catalogueState(centers: DiveCenter[], over: Partial<DiveCenterListState> = {}): DiveCenterListState {
  return { centers, resolved: true, error: undefined, ...over };
}

function divesState(dives: Dive[], over: Partial<DiveListState> = {}): DiveListState {
  return { dives, numbers: assignDiveNumbers(dives, 0), resolved: true, error: undefined, settingsError: undefined, ...over };
}

beforeEach(() => {
  // A press of *Try again* is the app's and not one card's (#106), so it outlives a test.
  forgetAsking();
  mockDownload.mockReturnValue('done');
  (syncEngine.request as jest.Mock).mockClear();
  mockUseDiveCenters.mockReturnValue(catalogueState([]));
  mockUseDives.mockReturnValue(divesState([]));
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockSearchCenters.mockResolvedValue([]);
  mockSearchCenters.mockClear();
  mockApply.mockClear();
  (router.push as jest.Mock).mockClear();
});

function allNodes(t: RenderResult) {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function labelled(t: RenderResult, label: string) {
  const node = allNodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`the centres directory rendered nothing labelled ${label}`);
  return node;
}

/** The rows a diver would read, top to bottom — the names, in the order they are drawn. */
function rowNames(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => typeof n.props?.accessibilityLabel === 'string' && String(n.props.accessibilityLabel).startsWith('Open '))
    .map((n) => String(n.props.accessibilityLabel).slice('Open '.length));
}

const show = () => render(<DiveCentersScreen />);

/** Types into the field the way a diver does — through the real `TextInput`, which is the
 * responder gate a device consults. */
async function type(t: RenderResult, text: string) {
  await fireEvent.changeText(labelled(t, 'Search centres'), text);
}

// --- The directory itself -------------------------------------------------------------------

/**
 * **It opens on the whole catalogue**, which is the one behavioural difference from
 * `SearchScreen`: that screen clears its list on arrival because the list it would otherwise show
 * is the logbook the diver has just left, and there is nowhere else in the app that *this* list
 * appears at all.
 */
it('opens on every centre the device holds, in a stable order', async () => {
  mockUseDiveCenters.mockReturnValue(
    catalogueState([centre({ name: 'Železná' }), centre({ name: 'aqua split' }), centre({ name: 'Ponorka' })]),
  );
  const t = await show();
  expect(rowNames(t)).toEqual(['aqua split', 'Ponorka', 'Železná']);
  expect(textIn(t)).toContain('3 centres');
});

// The row's second line is what the catalogue and the logbook together know — the two halves
// that make a directory of community shops worth reading (`formatCenterRow`).
it('says what the catalogue knows and how many dives the diver has there', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ id: 'c-p', name: 'Ponorka', country: 'CZ' })]));
  // A logbook with dives that are NOT this centre's in it, deliberately: a row counting
  // `dives.length` would read "4 dives" and satisfy any fixture where every dive was this
  // centre's. Two belong (one paired, one named by hand) and two do not.
  mockUseDives.mockReturnValue(
    divesState([
      dive({ centerId: 'c-p', centerName: 'Ponorka' }),
      dive({ centerName: 'ponorka' }),
      dive({ centerName: 'Aqua Split' }),
      dive({ centerName: null }),
    ]),
  );
  expect(textIn(await show())).toContain('CZ · 2 dives');
});

/**
 * **The logbook is read once, however many rows are drawn and whatever is typed** (#184). Each row
 * used to walk the whole logbook, again on every keystroke: with 500 dives paired by name that was
 * most of the time the list took to answer a letter.
 */
it('reads the logbook once for all its rows, and not again as the diver types', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState(Array.from({ length: 8 }, (_, i) => centre({ name: `Reef Divers ${i}` }))));
  const { dives, reads } = countedLogbook('center', 20);
  mockUseDives.mockReturnValue(divesState(dives));
  const t = await show();
  expect(rowNames(t)).toHaveLength(8);
  expect(reads()).toBe(20);

  await type(t, 'r');
  await type(t, 're');
  expect(rowNames(t)).toHaveLength(8);
  expect(reads()).toBe(20);
});

// A changed logbook arrives as a new array, and the counts must be that one's.
it('counts a dive logged or synced while the directory is open', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ id: 'c-p', name: 'Ponorka', country: 'CZ' })]));
  const first = dive({ centerId: 'c-p' });
  mockUseDives.mockReturnValue(divesState([first]));
  const t = await show();
  expect(textIn(t)).toContain('CZ · 1 dive');

  mockUseDives.mockReturnValue(divesState([dive({ centerName: 'ponorka' }), first]));
  await t.rerender(<DiveCentersScreen />);
  expect(textIn(t)).toContain('CZ · 2 dives');
});

it('says in review or only yours for the signed-in diver\u2019s own centres, before the country', async () => {
  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } } as never, resolved: true });
  mockUseDiveCenters.mockReturnValue(
    catalogueState([
      centre({ name: 'Alfa', country: 'CZ', createdBy: 'me', status: 'pending' }),
      centre({ name: 'Beta', createdBy: 'me', status: 'private' }),
      centre({ name: 'Gama', country: 'CZ', createdBy: 'someone', status: 'active' }),
    ]),
  );
  const text = textIn(await show());
  expect(text).toContain('in review · CZ');
  expect(text).toContain('only yours');
  expect(text).toContain('CZ');
});

/**
 * **A centre the diver has never dived with shows no count**, which is the standing rule of
 * `format/display.ts` doing real work: most rows in a community directory are shops this diver
 * has never used, and a column of `0 dives` would say the same nothing on every row.
 */
it('draws no second line at all for a centre with nothing behind either half', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' })]));
  const text = textIn(await show());
  expect(text).toContain('Ponorka');
  expect(text).not.toContain('0 dives');
});

it('calls an unnamed centre what the rest of the app calls one', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: null })]));
  expect(rowNames(await show())).toEqual([unnamedCenter()]);
});

/**
 * **A row is the board's** (#182, strip 8 of #93): at least 56, the name with its second line 3 under
 * it, and the rows tight, each on its own hairline. Three things made it 120: the list's `gap` of 20,
 * a 48 box around the name, and 10 before the second line.
 */
it('draws its rows as the board does: tight, the two lines 3 apart', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka', country: 'HR' }), centre({ name: 'Zlatolist' })]));
  const t = await show();
  const [list] = allNodes(t).filter((n) => n.props?.contentContainerStyle !== undefined);
  expect(StyleSheet.flatten(list?.props.contentContainerStyle as never)).not.toHaveProperty('gap');
  const row = labelled(t, 'Open Ponorka');
  expect(StyleSheet.flatten(row.props.style as never)).toMatchObject({
    minHeight: 56,
    gap: 3,
    paddingVertical: 10,
    borderTopWidth: 1,
  });
  // Two lines of text and nothing round either, so no box of its own can grow the row again.
  expect(row.children.map((child) => (typeof child === 'string' ? child : child.type))).toEqual(['Text', 'Text']);
});

it('opens a centre from its row', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ id: 'c-p', name: 'Ponorka' })]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Open Ponorka'));
  expect(String((router.push as jest.Mock).mock.calls[0]?.[0])).toBe('/center/c-p');
});

it('offers a way out', async () => {
  const t = await show();
  await fireEvent.press(labelled(t, 'Close centres'));
  expect(router.back).toHaveBeenCalled();
});

// --- Searching --------------------------------------------------------------------------------

// The fold is `foldForMatching`'s on both sides, which is why `zelezna` finds `Železná` here for
// the same reason it does in the logbook and on the server (§2.3, M2j).
it('filters the list as the diver types, accents folded', async () => {
  mockUseDiveCenters.mockReturnValue(
    catalogueState([centre({ name: 'Železná' }), centre({ name: 'Ponorka' })]),
  );
  const t = await show();
  await type(t, 'zelez');
  expect(rowNames(t)).toEqual(['Železná']);
  expect(textIn(t)).toContain('1 centre');
});

// #260. A list handed fewer rows after a scroll stays scrolled, so it opened at its end; and in a browser the
// jump that follows is a scroll, which dismisses the keyboard: the first letter landed and the rest went
// nowhere. Jest cannot scroll, and sees the one thing that prevents it: a new word, a new list.
it('gives every word a list of its own, and keeps it while the word is the same', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Barakuda' }), centre({ name: 'Ponorka' })]));
  const t = await show();
  const list = () => {
    const [node] = t.root ? t.root.queryAll((n) => n.props?.keyboardDismissMode !== undefined) : [];
    if (!node) throw new Error('no list');
    return node;
  };
  const whole = list();
  await type(t, ' ');
  expect(list()).toBe(whole);
  await type(t, 'b');
  const found = list();
  expect(found).not.toBe(whole);
  await type(t, 'b ');
  expect(list()).toBe(found);
  await type(t, 'ba');
  expect(list()).not.toBe(found);
});

it('says when nothing matches, which is not the same as having none', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' })]));
  const t = await show();
  await type(t, 'kotelna');
  expect(textIn(t)).toContain('No centres match your search.');
  expect(textIn(t).join(' ')).not.toContain('No dive centres yet');
});

// --- The online supplement (§2.3's "live search adds anything newer when online") ------------

describe('the live supplement', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** Lets the debounce fire and the two promises behind it settle. */
  async function settle() {
    await act(async () => {
      jest.advanceTimersByTime(LIVE_SEARCH_DELAY_MS);
    });
    await act(async () => {});
  }

  /**
   * **The rows go into the device's catalogue, not into a second list on screen.** That is the
   * whole design: `search_centers` renders with `public.sync_site`, so a row from it is
   * byte-for-byte a pulled row, and the live query re-renders with it. There is no merge-by-id
   * on this screen and no "local or remote" state on any row.
   */
  it('asks the server and hands what comes back to the catalogue', async () => {
    const row = { id: 'c-remote', name: 'Kotelna' } as never;
    mockSearchCenters.mockResolvedValue([row]);
    const t = await show();
    // **Accented and capitalised on purpose.** The query goes over the wire RAW — the server
    // folds it with `public.name_fold`, and a client that pre-folded would fold twice and
    // diverge silently (§2.3). A lowercase ASCII query would be identical to its own fold and
    // would let a client-side fold through unnoticed.
    await type(t, 'Železná');
    await settle();
    expect(mockSearchCenters).toHaveBeenCalledWith(expect.anything(), 'Železná');
    expect(mockApply).toHaveBeenCalledWith(expect.anything(), [row]);
  });

  /**
   * **The pause is real**, which is the half a "how many calls" test cannot see: with the delay
   * at zero the cleanup of each keystroke's effect still cancels the one before it, so the count
   * stays at one either way. What separates the two is whether anything is asked *before* the
   * diver has stopped typing.
   */
  it('waits for the diver to stop typing before it asks anything', async () => {
    const t = await show();
    await type(t, 'kot');
    await act(async () => {
      jest.advanceTimersByTime(LIVE_SEARCH_DELAY_MS - 1);
    });
    expect(mockSearchCenters).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(mockSearchCenters).toHaveBeenCalledTimes(1);
  });

  // A keystroke is not a question: seven of them would be seven round trips, six already stale
  // when they land. What the pause delays is a list getting longer, never a list appearing.
  it('asks once for a name typed in one go, not once per keystroke', async () => {
    const t = await show();
    await type(t, 'k');
    await type(t, 'ko');
    await type(t, 'kot');
    await settle();
    expect(mockSearchCenters).toHaveBeenCalledTimes(1);
    expect(mockSearchCenters).toHaveBeenCalledWith(expect.anything(), 'kot');
  });

  // `search_centers` raises when it is given neither a query nor a position, so an empty field is
  // a call that would only ever be an error — and the whole catalogue is already on screen.
  it('never asks for an empty query', async () => {
    const t = await show();
    await type(t, 'kot');
    await type(t, '   ');
    await settle();
    expect(mockSearchCenters).not.toHaveBeenCalled();
  });

  // Nothing to write is nothing to write: an empty answer must not reach the catalogue at all,
  // or every keystroke made out of signal would be a write.
  it('writes nothing when the server had nothing to add', async () => {
    const t = await show();
    await type(t, 'kotelna');
    await settle();
    expect(mockSearchCenters).toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
  });

  /**
   * §1: the app runs offline. `searchCenters` answers `[]` for every way of failing and this
   * screen says nothing about it — a notice under a search field that fired on every keystroke
   * made out of signal is the message with no gesture beneath it §0.6 objects to four times.
   */
  it('says nothing when the supplement fails, and keeps the device’s own rows on screen', async () => {
    mockSearchCenters.mockRejectedValue(new Error('offline'));
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' })]));
    const t = await show();
    await type(t, 'pon');
    await settle();
    expect(rowNames(t)).toEqual(['Ponorka']);
    expect(textIn(t).join(' ')).not.toContain('Couldn');
  });

  // A write that rejects is the same outcome as a server that never answered — the device's own
  // rows, already on screen — and must not take the screen down with it.
  it('survives a catalogue that refused the write', async () => {
    mockSearchCenters.mockResolvedValue([{ id: 'c-remote' } as never]);
    mockApply.mockRejectedValue(new Error('locked'));
    const t = await show();
    await type(t, 'kot');
    await settle();
    expect(textIn(t).join(' ')).not.toContain('Couldn');
  });
});

// --- The four states, kept apart --------------------------------------------------------------

// §10: a screen with no answer must not state one. An unread catalogue and an empty one are the
// same `[]`.
it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([], { resolved: false }));
  const text = textIn(await show()).join(' ');
  expect(text).not.toContain('No dive centres yet');
  expect(text).not.toContain('0 centres');
});

it('reports a failed read rather than an empty directory', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const text = textIn(await show());
  expect(text).toContain(catalogueUnreadable());
  expect(text.join(' ')).not.toContain('No dive centres yet');
});

/**
 * **One sentence for a guest and a signed-in diver alike** (#28) — the sites directory's reason:
 * a guest's phone downloads the community's centres too, so both wait for the next sync.
 */
const EMPTY_CENTRES =
  'No dive centres yet. On a dive, tap “Centre” and type a name to find or create one; your next sync brings the community’s.';

it('says why it is empty, and says the same to a guest as to a signed-in diver (#28)', async () => {
  const guest = textIn(await show()).join(' ');
  expect(guest).toContain(EMPTY_CENTRES);
  expect(guest).not.toContain('until you sign in');

  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
  const member = textIn(await show()).join(' ');
  expect(member).toContain(EMPTY_CENTRES);
});

/**
 * **Until the first download is done, an empty list is not an empty catalogue** (#106), the sites
 * directory's rule and its words, which are the Map's.
 */
describe('before the whole catalogue has been here once (#106)', () => {
  const DOWNLOADING = 'Downloading dive sites and centres…';
  const FAILED = 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.';
  const NONE = /No dive centres yet|No centres match|next sync/;
  const line = (t: RenderResult) => allNodes(t).filter((n) => [n.props?.style].flat(5).includes(makeStyles('light').centerSummary)).flatMap((n) => n.children);

  it.each(['guest', 'member'] as const)('says to a %s that it is on its way, where the count will stand', async (who) => {
    if (who === 'member') mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
    mockDownload.mockReturnValue('running');
    const t = await show();
    expect(line(t)).toEqual([DOWNLOADING]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
    expect(textIn(t)).not.toContain('Try again');
  });

  it('counts what has landed so far, then all of it', async () => {
    mockDownload.mockReturnValue('running');
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' }), centre({ name: 'Kotelna' })]));
    const t = await show();
    expect(line(t)).toEqual(['2 centres\u00A0· downloading…']);
    mockDownload.mockReturnValue('done');
    await t.rerender(<DiveCentersScreen />);
    expect(line(t)).toEqual(['2 centres']);
  });

  it('does not say that nothing matches a search while more is coming', async () => {
    mockDownload.mockReturnValue('running');
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' })]));
    const t = await show();
    await fireEvent.changeText(labelled(t, 'Search centres'), 'nautica');
    expect(line(t)).toEqual([DOWNLOADING]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
  });

  it.each(['guest', 'member'] as const)('says to a %s that it failed, and asks again when pressed', async (who) => {
    if (who === 'member') mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
    mockDownload.mockReturnValue('failed');
    (syncEngine.request as jest.Mock).mockResolvedValueOnce({ kind: 'failed' });
    const t = await show();
    expect(textIn(t)).toContain(FAILED);
    expect(line(t)).toEqual([]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
    expect(syncEngine.request).not.toHaveBeenCalled();
    await fireEvent.press(labelled(t, 'Try again'));
    expect(syncEngine.request).toHaveBeenCalledTimes(1);
  });

  it('says so over the part that came, which it still counts', async () => {
    mockDownload.mockReturnValue('failed');
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' })]));
    const t = await show();
    expect(textIn(t)).toContain(FAILED);
    expect(line(t)).toEqual(['1 centre']);
    expect(rowNames(t)).toEqual(['Ponorka']);
  });

  // The card brings no gap of its own: under a title with no count it is told to (review of PR #258).
  it('keeps the card off the title, and under a count leaves the gap to the count', async () => {
    const card = (t: RenderResult) => allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').downloadNotice));
    const gap = (t: RenderResult) => StyleSheet.flatten(card(t)?.props.style)?.marginTop;
    mockDownload.mockReturnValue('failed');
    const bare = await show();
    expect(card(bare)).toBeDefined();
    expect(gap(bare)).toBe(makeStyles('light').downloadNoticeLeading.marginTop);
    await cleanup();
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Vis' })]));
    const counted = await show();
    expect(card(counted)).toBeDefined();
    expect(gap(counted)).toBeUndefined();
  });

  // §10: no answer, no statement. The one about the download may come after the one about the list.
  it('says nothing of an empty list before it knows whether one is under way', async () => {
    mockDownload.mockReturnValue('unread');
    const t = await show();
    expect(line(t)).toEqual([]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
    expect(textIn(t)).not.toContain(FAILED);
  });

  // A list that could not be read is not made readable by a download.
  it.each(['running', 'failed'] as const)('says only that the catalogue cannot be read when it cannot (%s)', async (state) => {
    mockDownload.mockReturnValue(state);
    mockUseDiveCenters.mockReturnValue(catalogueState([], { error: new Error('nope') }));
    const t = await show();
    expect(textIn(t)).toContain(catalogueUnreadable());
    expect(textIn(t)).not.toContain(FAILED);
    expect(line(t)).toEqual([]);
  });

  it('speaks Czech', async () => {
    mockDownload.mockReturnValue('running');
    setActiveLanguage('cs');
    try {
      expect(line(await show())).toEqual(['Stahuji lokality a centra…']);
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });
});

// §0.1's sweep: nothing on this screen is painted from outside the sheet, and nothing here is a
// depth.
it('paints nothing of its own', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka', country: 'CZ' })]));
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
});


// ---------------------------------------------------------------------------------------
// Czech (M3h)
// ---------------------------------------------------------------------------------------

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('says the same empty sentence to a guest in Czech (#28)', async () => {
    expect(textIn(await show()).join(' ')).toContain(
      'Zatím žádná potápěčská centra. U ponoru klepněte na „Centrum“ a napište název — centrum najdete, nebo vytvoříte nové. Další synchronizace stáhne ta komunitní.',
    );
  });

  it('heads the directory, counts it and prompts its search in Czech', async () => {
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' }), centre({ name: 'Kotelna' })]));
    const said = textIn(await show());
    expect(said).toContain('Potápěčská centra');
    expect(said).toContain('2 centra');
    expect(said).not.toContain('Dive centres');
  });

  /**
   * **This screen's own subscription** (`useT`, src/i18n), and the only thing that proves it is
   * there: nothing is re-rendered by the test, so the repaint can only come from this screen
   * hearing i18next's `languageChanged`. `LanguageSync` is a sibling in the root layout and its
   * state change reaches nobody here — without the hook a diver would change the setting in
   * Settings, come back, and read the old words until something else redrew the screen.
   */
  it('repaints itself when the language changes under it', async () => {
    await cleanup();
    setActiveLanguage('en');
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: 'Ponorka' })]));
    const t = await show();
    expect(textIn(t)).toContain('Dive centres');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Potápěčská centra');
    expect(textIn(t)).not.toContain('Dive centres');
  });
});
