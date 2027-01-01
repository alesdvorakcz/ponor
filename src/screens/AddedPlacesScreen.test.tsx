import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload, useFirstLogbookDownload } from '../cloud/catalogueDownload';
import { syncEngine } from '../cloud/syncEngine';
import { useLogbookOwner } from '../cloud/useLogbookOwner';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { sharePlaces } from '../db/catalogue';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable } from '../domain/logbook';
import { type DiveCenter, type DiveSite } from '../domain/types';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { setActiveLanguage } from '../i18n';
import AddedPlacesScreen from './AddedPlacesScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
}));
// How the download is going and whose logbook the phone keeps: each has a suite of its own.
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(), useFirstLogbookDownload: jest.fn() }));
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: false, missing: [] } }));
jest.mock('../cloud/useLogbookOwner', () => ({ useLogbookOwner: jest.fn() }));
jest.mock('../cloud/usePlaceViewer', () => ({ usePlaceViewer: jest.fn() }));
jest.mock('../db/client', () => ({ db: {} }));
jest.mock('../db/catalogue', () => ({ sharePlaces: jest.fn(async () => {}) }));
jest.mock('../db/useTrusted', () => ({ useTrusted: jest.fn(() => false) }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));

const when = '2026-08-16T00:00:00.000Z';
const row = (id: string, name: string | null) => ({
  id, name, country: 'HR', latitude: 43.06, longitude: 16.1, description: null, source: null, rejectedAt: null, rejectionNote: null,
  createdBy: 'me', status: 'active', mergedInto: null, createdAt: when, updatedAt: when, deletedAt: null, dirty: false,
});
const site = (id: string, name: string | null, over: Partial<DiveSite> = {}) =>
  ({ ...row(id, name), altNames: [], siteTypes: [], regionId: null, entry: ['boat'], salinity: null, waterBody: null, maxDepthM: 24, minDepthM: null, research: null, notice: null, ...over }) as unknown as DiveSite;
const centre = (id: string, name: string | null, over: Partial<DiveCenter> = {}) => ({ ...row(id, name), ...over }) as unknown as DiveCenter;

const SITES = [
  site('teti', 'Hrid Teta'),
  site('kamena', 'Kamena vrata', { status: 'private' }),
  site('hlubina', 'Lom Hlubina', { status: 'private', country: 'CZ', latitude: null, longitude: null, entry: ['shore'], maxDepthM: 18 }),
  site('bor', 'Rt Borovica', { status: 'pending' }),
  site('boje', 'Cvičná bóje', { status: 'private', rejectedAt: when }),
  site('other', 'Somebody’s', { createdBy: 'other' }),
  site('import', 'Blue Hole', { createdBy: null }),
];
const CENTRES = [centre('kom', 'Dive Komorač', { status: 'private' }), centre('their', 'Their Centre', { createdBy: 'other' })];
const DIVES = [
  dive({ id: 'd1', date: '2026-07-01', siteId: 'kamena', siteName: 'Kamena vrata', centerId: 'kom', centerName: 'Dive Komorač' }),
  dive({ id: 'd2', date: '2026-07-02', siteId: 'kamena', siteName: 'Kamena vrata', centerId: null, centerName: null }),
];

const logbook = useFirstLogbookDownload as jest.Mock;
const catalogue = useCatalogueDownload as jest.Mock;
/** A new phone, where both are on their way together. */
const download = { mockReturnValue: (state: string) => { logbook.mockReturnValue(state); catalogue.mockReturnValue(state); } };
type Read = { resolved?: boolean; error?: Error };
function places(sites: DiveSite[], centers: DiveCenter[], over: Read = {}, centresOver: Read = over) {
  (useDiveSites as jest.Mock).mockImplementation(() => ({ sites, resolved: true, error: undefined, ...over }));
  (useDiveCenters as jest.Mock).mockImplementation(() => ({ centers, resolved: true, error: undefined, ...centresOver }));
}
const guest = () => (usePlaceViewer as jest.Mock).mockReturnValue({ signedIn: false, userId: null });

beforeEach(() => {
  forgetAsking();
  jest.clearAllMocks();
  download.mockReturnValue('done');
  (usePlaceViewer as jest.Mock).mockReturnValue({ signedIn: true, userId: 'me' });
  (useLogbookOwner as jest.Mock).mockReturnValue(null);
  (useDives as jest.Mock).mockImplementation(() => ({ dives: DIVES, numbers: new Map(), resolved: true, error: undefined }));
  (useDiveRegions as jest.Mock).mockReturnValue({ regions: [], byId: new Map(), resolved: true, error: undefined });
  (useKeyboardShown as jest.Mock).mockReturnValue(false);
  places(SITES, CENTRES);
});

const nodes = (t: RenderResult) => (t.root ? [t.root, ...t.root.queryAll(() => true)] : []);
const said = (t: RenderResult) => nodes(t).filter((n) => n.type === 'Text').map((n) => n.children.filter((c) => typeof c === 'string').join('').replace(/\u00a0/g, ' ')).filter((s) => s !== '');
const labelled = (t: RenderResult, label: string) => {
  const node = nodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`nothing labelled ${label}`);
  return node;
};
const field = (t: RenderResult) => {
  const node = nodes(t).find((n) => n.type === 'TextInput');
  if (node === undefined) throw new Error('no field');
  return node;
};
const show = () => render(<AddedPlacesScreen />);

describe('the page', () => {
  it('lists what the diver added by where each stands, each row with its kind and what is known of it', async () => {
    expect(said(await show())).toEqual([
      'Added by you',
      '5 sites · 1 centre',
      'Only yours · 3', 'Share all',
      'Dive Komorač', 'centre · HR · 1 dive',
      'Kamena vrata', 'site · HR · Boat · 24.0 m · 2 dives',
      'Lom Hlubina', 'site · no position · CZ · Shore · 18.0 m',
      'In review · 1',
      'Rt Borovica', 'site · HR · Boat · 24.0 m',
      'Not added to the community · 1',
      'Cvičná bóje', 'site · HR · Boat · 24.0 m',
      'Public · 1',
      'Hrid Teta', 'site · HR · Boat · 24.0 m',
    ]);
  });

  it('opens the page of the site or the centre pressed', async () => {
    const t = await show();
    await fireEvent.press(labelled(t, 'Open Kamena vrata'));
    await fireEvent.press(labelled(t, 'Open Dive Komorač'));
    expect((router.push as jest.Mock).mock.calls).toEqual([['/site/kamena'], ['/center/kom']]);
  });

  it('goes back to where it was opened from, and to Search when nothing is under it', async () => {
    const t = await show();
    await fireEvent.press(labelled(t, 'Close the places you added'));
    expect(router.back).toHaveBeenCalledTimes(1);
    (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
    await fireEvent.press(labelled(t, 'Close the places you added'));
    expect(router.replace).toHaveBeenCalledWith('/search');
  });

  it('names a place that has lost its name', async () => {
    places([site('x', null)], [centre('y', null)]);
    const t = await show();
    expect(said(t)).toEqual(expect.arrayContaining(['Unnamed site', 'Unnamed centre']));
  });

  it('says it all in Czech', async () => {
    setActiveLanguage('cs');
    try {
      const t = await show();
      expect(said(t)).toEqual(expect.arrayContaining([
        'Přidáno vámi', '5 lokalit · 1 centrum', 'Jen vaše · 3', 'V kontrole · 1', 'Nepřidáno do komunity · 1', 'Veřejné · 1',
        'lokalita · bez polohy · CZ · Břeh · 18,0 m', 'centrum · HR · 1 ponor',
      ]));
      expect(field(t).props.placeholder).toBe('Hledat v přidaných místech');
      await cleanup();
    } finally {
      setActiveLanguage('en');
    }
  });
});

describe('a typed word', () => {
  it('searches this page alone, and the line counts what it found', async () => {
    const t = await show();
    await fireEvent.changeText(field(t), 'kom');
    expect(said(t)).toEqual(['Added by you', '1 centre', 'Only yours · 1', 'Dive Komorač', 'centre · HR · 1 dive']);
    // Another diver's place and an imported one are in the two lists, not here.
    await fireEvent.changeText(field(t), 'blue hole');
    expect(said(t)).toEqual(['Added by you', 'Nothing matches your search.']);
  });

  it('says by which other name a site was found, and finds one by its region', async () => {
    places([site('a', 'Teti', { altNames: ['Vassilios'] as never }), site('b', 'Greben', { regionId: 'r' })], []);
    (useDiveRegions as jest.Mock).mockReturnValue({ regions: [{ id: 'r', name: 'Dalmatia', countries: ['HR'] }], byId: new Map(), resolved: true, error: undefined });
    const t = await show();
    await fireEvent.changeText(field(t), 'vassil');
    expect(said(t)).toEqual(['Added by you', '1 site', 'Public · 1', 'Teti', 'also called Vassilios · site · HR · Boat · 24.0 m']);
    await fireEvent.changeText(field(t), 'dalmatia');
    expect(said(t)).toContain('Greben');
  });

  // Found by the independent review. A list handed fewer rows after a scroll keeps its offset, and in a browser
  // the jump that follows dismisses the keyboard: the first letter landed and the rest went nowhere.
  it('gives every word a list of its own, and keeps it while the word is the same', async () => {
    const list = (t: RenderResult) => {
      const node = nodes(t).find((n) => n.type === 'RCTScrollView');
      if (node === undefined) throw new Error('no list');
      return node;
    };
    const t = await show();
    const whole = list(t);
    await fireEvent.changeText(field(t), ' ');
    expect(list(t)).toBe(whole);
    await fireEvent.changeText(field(t), 'k');
    const found = list(t);
    expect(found).not.toBe(whole);
    await fireEvent.changeText(field(t), 'k ');
    expect(list(t)).toBe(found);
  });

  it('stands on the keys while they are up, with no gap for the home indicator they cover', async () => {
    const dock = async () => {
      const t = await render(
        <SafeAreaInsetsContext.Provider value={{ top: 59, right: 0, bottom: 34, left: 0 }}>
          <AddedPlacesScreen />
        </SafeAreaInsetsContext.Provider>,
      );
      const gaps = nodes(t).map((n) => StyleSheet.flatten(n.props?.style) as { paddingBottom?: number; gap?: number } | undefined).filter((s) => s?.gap === 12 && s.paddingBottom !== undefined).map((s) => s?.paddingBottom);
      await cleanup();
      return gaps;
    };
    expect(await dock()).toEqual([46]);
    (useKeyboardShown as jest.Mock).mockReturnValue(true);
    expect(await dock()).toEqual([12]);
  });
});

// The button and its question have a suite of their own (`ShareAll`); here, when the page offers it and for what.
describe('sharing all of them', () => {
  it('shares what only the diver sees and could be found, and nothing that was turned down', async () => {
    const t = await show();
    expect(said(t).filter((s) => s === 'Share all')).toHaveLength(1);
    await fireEvent.press(labelled(t, 'Share all'));
    await fireEvent.press(labelled(t, 'Share 2 places'));
    expect((sharePlaces as jest.Mock).mock.calls).toEqual([[{}, [{ kind: 'center', id: 'kom' }, { kind: 'site', id: 'kamena' }]]]);
  });

  it('is offered beside no other heading, however many stand under it', async () => {
    const two = (id: string, over: Partial<DiveSite>) => [site(`${id}1`, `${id} one`, over), site(`${id}2`, `${id} two`, over)];
    places([...two('review', { status: 'pending' }), ...two('declined', { status: 'private', rejectedAt: when }), ...two('public', {})], []);
    const t = await show();
    expect(said(t)).toEqual(expect.arrayContaining(['In review · 2', 'Not added to the community · 2', 'Public · 2']));
    expect(said(t)).not.toContain('Share all');
  });

  it('is not offered under a typed word, when all would not be what is seen', async () => {
    const t = await show();
    await fireEvent.changeText(field(t), 'm');
    expect(said(t)).toEqual(expect.arrayContaining(['Dive Komorač', 'Kamena vrata', 'Lom Hlubina']));
    expect(said(t)).not.toContain('Share all');
  });

  it.each(['running', 'failed'])('is not offered while the places are not all here: %s', async (state) => {
    download.mockReturnValue(state);
    expect(said(await show())).not.toContain('Share all');
  });

  it('is not offered when one kind could not be read', async () => {
    places(SITES, CENTRES, {}, { error: new Error('disk') });
    expect(said(await show())).not.toContain('Share all');
  });

  it('asks who is signed in, and not whose logbook the phone keeps', async () => {
    guest();
    (useLogbookOwner as jest.Mock).mockReturnValue({ id: 'me', email: null });
    const t = await show();
    await fireEvent.press(labelled(t, 'Share all'));
    expect(said(t)).toContain('Places are shared by signed-in divers.');
  });
});

describe('a guest', () => {
  const made = { createdBy: null, dirty: true, status: 'private' } as const;
  it('sees what this phone made, under one heading', async () => {
    guest();
    places([site('a', 'Moje', made), site('b', 'Blue Hole', { createdBy: null })], []);
    expect(said(await show())).toEqual(['Added by you', '1 site', 'Only yours · 1', 'Moje', 'site · HR · Boat · 24.0 m']);
  });

  it('still sees an account’s places on the phone that keeps its logbook', async () => {
    guest();
    (useLogbookOwner as jest.Mock).mockReturnValue({ id: 'me', email: null });
    expect(said(await show())).toContain('5 sites · 1 centre');
  });
});

describe('what is said before it is known', () => {
  const NONE = 'You haven’t added any sites or centres yet.';

  it('says that nothing was added only when that is known', async () => {
    places([site('import', 'Blue Hole', { createdBy: null })], []);
    expect(said(await show())).toEqual(['Added by you', NONE]);
  });

  it.each([
    ['the tables have not answered', () => places([], [], { resolved: false })],
    ['one of them has not', () => places([], [], {}, { resolved: false })],
    ['nobody knows yet who is signed in', () => { places([], []); download.mockReturnValue('unread'); }],
  ])('says nothing while %s', async (_, set) => {
    set();
    expect(said(await show())).toEqual(['Added by you']);
  });

  it('lists and counts nothing before it is known whose the places are', async () => {
    download.mockReturnValue('unread');
    expect(said(await show())).toEqual(['Added by you']);
  });

  it('says that the places are on their way, with what has landed', async () => {
    download.mockReturnValue('running');
    expect(said(await show())).toContain('5 sites · 1 centre · downloading…');
    await cleanup();
    places([], []);
    expect(said(await show())).toEqual(['Added by you', 'Downloading dive sites and centres…']);
  });

  it('never says that nothing matches while they are', async () => {
    download.mockReturnValue('running');
    const t = await show();
    await fireEvent.changeText(field(t), 'nowhere');
    expect(said(t)).toEqual(['Added by you', 'Downloading dive sites and centres…']);
  });

  it('asks again for a download that failed', async () => {
    download.mockReturnValue('failed');
    (syncEngine.request as jest.Mock).mockResolvedValue({ kind: 'failed' });
    places([], []);
    const t = await show();
    expect(said(t)).not.toContain(NONE);
    expect(said(t).join(' ')).toContain('Couldn’t download the dive sites and centres just now.');
    await fireEvent.press(labelled(t, 'Try again'));
    expect(syncEngine.request).toHaveBeenCalledTimes(1);
  });

  // Somebody who used Ponor as a guest has the catalogue when they sign in, and only their own is on its way.
  describe('after a guest has signed in', () => {
    beforeEach(() => catalogue.mockReturnValue('done'));

    it('speaks of the logbook that is coming, and not of sites and centres that are here', async () => {
      logbook.mockReturnValue('running');
      expect(said(await show())).toContain('5 sites · 1 centre · downloading…');
      await cleanup();
      places([], []);
      expect(said(await show())).toEqual(['Added by you', 'Downloading your logbook…']);
    });

    it('says that it did not come, in the search page’s words', async () => {
      logbook.mockReturnValue('failed');
      const t = await show();
      expect(said(t).slice(0, 3)).toEqual(['Added by you', '5 sites · 1 centre', 'Your logbook isn’t all here yet.']);
      expect(said(t).join(' ')).not.toContain('Couldn’t download');
    });
  });

  it('offers no try to nobody: a session that ended before its places were in', async () => {
    guest();
    (useLogbookOwner as jest.Mock).mockReturnValue({ id: 'me', email: null });
    download.mockReturnValue('failed');
    const t = await show();
    expect(said(t)).toContain('Your logbook isn’t all here yet.');
    expect(said(t)).not.toContain('Try again');
  });

  it.each([
    ['the sites', { error: new Error('disk') }, {}],
    ['the centres', {}, { error: new Error('disk') }],
  ])('says so when %s could not be read, and does not add up the rest', async (_, sites, centres) => {
    places(SITES, [], sites, centres);
    const t = await show();
    expect(said(t).slice(0, 2)).toEqual(['Added by you', catalogueUnreadable()]);
    expect(said(t)).not.toContain(NONE);
  });
});
