import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import {
  AdminCallError,
  approvePlace,
  editPlace,
  fetchDiver,
  fetchPlace,
  fetchQueue,
  hidePlace,
  mergePlace,
  searchPlaces,
  unhidePlace,
} from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { aPlace, OTHER_ID, PUBLIC_ID, SITE_ID } from './adminFixtures';
import { PlacePage } from './PlacePage';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchPlace: jest.fn(),
  fetchQueue: jest.fn(),
  fetchDiver: jest.fn(),
  editPlace: jest.fn(),
  hidePlace: jest.fn(),
  unhidePlace: jest.fn(),
  mergePlace: jest.fn(),
  searchPlaces: jest.fn(),
  approvePlace: jest.fn(),
}));

const publicPlace = (over: Parameters<typeof aPlace>[0] = {}) =>
  aPlace({
    status: 'active',
    approvedAt: '2026-10-03T10:00:00Z',
    approvedVia: 'review',
    dives: 14,
    openSuggestions: 2,
    notes: [{ id: 'n1', kind: 'position', note: 'x', researchedAt: null }],
    ...over,
  });

beforeEach(() => {
  (fetchPlace as jest.Mock).mockResolvedValue(publicPlace());
  (fetchQueue as jest.Mock).mockResolvedValue([]);
  (fetchDiver as jest.Mock).mockResolvedValue(null);
  (editPlace as jest.Mock).mockResolvedValue(undefined);
  (hidePlace as jest.Mock).mockResolvedValue(undefined);
  (unhidePlace as jest.Mock).mockResolvedValue(undefined);
  (mergePlace as jest.Mock).mockResolvedValue(0);
  (searchPlaces as jest.Mock).mockResolvedValue([]);
  (approvePlace as jest.Mock).mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

const refused = (code: string) => new AdminCallError('admin_x', { code });

function context(): AdminSlotContext {
  return { view: 'places', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn() };
}

function Pane({ ctx, kind = 'site' }: { ctx: AdminSlotContext; kind?: 'site' | 'center' }) {
  const [store] = useState(createOverlayStore);
  return (
    <AdminOverlayContext.Provider value={store}>
      <PlacePage item={{ placeKind: kind, id: SITE_ID }} ctx={ctx} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function open(ctx = context(), kind: 'site' | 'center' = 'site') {
  await render(<Pane ctx={ctx} kind={kind} />);
  await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
  return ctx;
}

describe('PlacePage', () => {
  describe('a public place', () => {
    it('shows its facts, how and when it was approved, what points at it, and the three acts', async () => {
      await open();
      expect(screen.getByText('Site · public')).toBeTruthy();
      expect(screen.getByText('Rt Example')).toBeTruthy();
      expect(screen.getByText('Approved 3 Oct · from ana@example.com')).toBeTruthy();
      expect(screen.getByText('14 dives point here · 2 open suggestions · 1 research note')).toBeTruthy();
      expect(screen.getByText('The place')).toBeTruthy();
      expect(screen.getByText('A wall on the south-west point.')).toBeTruthy();
      expect(screen.getByLabelText('Edit')).toBeTruthy();
      expect(screen.getByLabelText('Merge into…')).toBeTruthy();
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
      expect(screen.queryByLabelText('Unhide')).toBeNull();
    });

    it.each([
      ['import', 'Approved 3 Oct · from the OpenStreetMap import'],
      ['trusted', 'Approved 3 Oct · through trust · from ana@example.com'],
      ['existing', 'Public before review existed · from ana@example.com'],
    ])('says how a place approved %s got there', async (via, line) => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ approvedVia: via }));
      await open();
      expect(screen.getByText(line)).toBeTruthy();
    });

    it('says only who sent it when it was never approved by a date, and a diver when nobody did', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ approvedAt: null, approvedVia: null, creatorEmail: null }));
      await open();
      expect(screen.getByText('From a diver')).toBeTruthy();
    });

    it('renders a place with no name, no position and no counts', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(
        publicPlace({ fields: { description: 'x'.repeat(2000) }, nearby: [], dives: 0, openSuggestions: 0, notes: [] }),
      );
      await open();
      expect(screen.getByText('Unnamed site')).toBeTruthy();
      expect(screen.getByText('0 dives point here · 0 open suggestions · 0 research notes')).toBeTruthy();
    });

    it('shows a centre as a centre', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ kind: 'center', fields: { name: 'Example Diving', country: 'HR' } }));
      await open(context(), 'center');
      expect(screen.getByText('Centre · public')).toBeTruthy();
      expect(fetchPlace).toHaveBeenCalledWith({}, 'center', SITE_ID);
    });

    it('says it in Czech', async () => {
      setActiveLanguage('cs');
      await open();
      expect(screen.getByText('Lokalita · veřejná')).toBeTruthy();
      expect(screen.getByText('Ukazuje sem 14 ponorů · 2 otevřené návrhy · 1 poznámka výzkumu')).toBeTruthy();
      expect(screen.getByLabelText('Upravit')).toBeTruthy();
      expect(screen.getByLabelText('Sloučit do…')).toBeTruthy();
      expect(screen.getByLabelText('Skrýt…')).toBeTruthy();
    });
  });

  describe('Edit', () => {
    it('opens the editor and saves only what changed', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      expect(screen.getByText('Everyone gets it on their next sync.')).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Description'), 'The wall below the lighthouse.');
      await fireEvent.press(screen.getByLabelText('Save'));
      await waitFor(() => expect(editPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, { description: 'The wall below the lighthouse.' }));
      await waitFor(() => expect(screen.getByText(/^Saved\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
    });

    it('Cancel goes back and saves nothing', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
      expect(editPlace).not.toHaveBeenCalled();
    });

    it('keeps the editor and what was typed when the save is refused for another reason', async () => {
      (editPlace as jest.Mock).mockRejectedValue(refused('22023'));
      await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'Typed words.');
      await fireEvent.press(screen.getByLabelText('Save'));
      await waitFor(() => expect(screen.getByText('The server doesn’t take that.')).toBeTruthy());
      expect(screen.getByLabelText('Description').props.value).toBe('Typed words.');
      expect(screen.getByLabelText('Save')).toBeTruthy();
    });

    it('a place hidden meanwhile (55000) is said from what it is now', async () => {
      (editPlace as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'New.');
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'hidden' }));
      await fireEvent.press(screen.getByLabelText('Save'));
      await waitFor(() => expect(screen.getByText('Not saved: the place was hidden meanwhile.')).toBeTruthy());
      expect(screen.getByLabelText('Unhide')).toBeTruthy();
      expect(screen.queryByLabelText('Hide…')).toBeNull();
    });
  });

  describe('Merge into…', () => {
    it('opens the chooser over the place’s header and merges into a public place', async () => {
      (searchPlaces as jest.Mock).mockResolvedValue([
        { kind: 'site', id: OTHER_ID, name: 'Big Wall', status: 'active', country: 'HR', position: null, dives: 3, creatorEmail: null, mergedIntoName: null },
      ]);
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Merge into…'));
      expect(screen.getByLabelText('Search every public place')).toBeTruthy();
      expect(screen.getByText('Rt Example')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Public Wall'));
      await fireEvent.press(screen.getByLabelText('Merge into Public Wall…'));
      expect(screen.getByText(/The 14 dives logged there point at Public Wall/u)).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Merge'));
      await waitFor(() => expect(mergePlace).toHaveBeenCalledWith({}, 'site', SITE_ID, PUBLIC_ID));
      await waitFor(() => expect(screen.getByText(/^Merged\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });

    it('Cancel goes back to the page', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Merge into…'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
      expect(mergePlace).not.toHaveBeenCalled();
    });
  });

  describe('Hide…', () => {
    it('asks first with the place’s real counts, then hides, and the page becomes a hidden one', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      expect(screen.getByText('Hide Rt Example?')).toBeTruthy();
      expect(screen.getByText(/does not erase its text/u)).toBeTruthy();
      expect(screen.getByText(/14 dives logged there keep its name/u)).toBeTruthy();
      expect(screen.getByText(/Its 2 open suggestions are rejected/u)).toBeTruthy();
      expect(hidePlace).not.toHaveBeenCalled();
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'hidden' }));
      await fireEvent.press(screen.getByLabelText('Hide'));
      await waitFor(() => expect(hidePlace).toHaveBeenCalledWith({}, 'site', SITE_ID));
      await waitFor(() => expect(screen.getByText(/^Done\. It disappears for everyone/u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.getByLabelText('Unhide')).toBeTruthy());
    });

    it('runs once on a double press', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      await doubleTap(screen.getByLabelText('Hide'));
      await waitFor(() => expect(hidePlace).toHaveBeenCalledTimes(1));
    });

    it('Cancel hides nothing', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(hidePlace).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
    });

    it('P0002 says it is no longer there and leaves no acts', async () => {
      (hidePlace as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      await fireEvent.press(screen.getByLabelText('Hide'));
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Edit')).toBeNull();
      expect(screen.queryByLabelText('Hide…')).toBeNull();
    });

    it('55000 is explained from the place now (merged meanwhile), never a bare "changed"', async () => {
      (hidePlace as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'merged', mergedInto: PUBLIC_ID, mergedIntoName: 'Public Wall' }));
      await fireEvent.press(screen.getByLabelText('Hide'));
      await waitFor(() => expect(screen.getByText('Not hidden: the place was merged into another meanwhile.')).toBeTruthy());
      expect(screen.getByLabelText('Open Public Wall')).toBeTruthy();
      expect(screen.queryByLabelText('Hide…')).toBeNull();
    });
  });

  describe('a hidden place', () => {
    beforeEach(() => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'hidden' }));
    });

    it('says what hiding did and offers Unhide and Edit', async () => {
      await open();
      expect(screen.getByText('Site · hidden')).toBeTruthy();
      expect(screen.getByText(/^Hidden\. It has left everyone’s map/u)).toBeTruthy();
      expect(screen.getByLabelText('Unhide')).toBeTruthy();
      expect(screen.getByLabelText('Edit')).toBeTruthy();
      expect(screen.queryByLabelText('Hide…')).toBeNull();
      expect(screen.queryByLabelText('Merge into…')).toBeNull();
    });

    it('Unhide is one call and brings the page back as public', async () => {
      const ctx = await open();
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace());
      await doubleTap(screen.getByLabelText('Unhide'));
      await waitFor(() => expect(unhidePlace).toHaveBeenCalledWith({}, 'site', SITE_ID));
      expect(unhidePlace).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.getByText(/^Unhidden\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.getByLabelText('Hide…')).toBeTruthy());
    });

    it('Edit works on a hidden place', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'Clean.');
      await fireEvent.press(screen.getByLabelText('Save'));
      await waitFor(() => expect(editPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, { description: 'Clean.' }));
    });

    it('Unhide refused 55000 because it is public already says so', async () => {
      (unhidePlace as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace());
      await fireEvent.press(screen.getByLabelText('Unhide'));
      await waitFor(() => expect(screen.getByText('Not unhidden: the place is public already.')).toBeTruthy());
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
    });
  });

  describe('a merged place', () => {
    it('names its survivor, has no acts, and opens the survivor’s page', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'merged', mergedInto: PUBLIC_ID, mergedIntoName: 'Public Wall' }));
      const ctx = await open();
      expect(screen.getByText('Site · merged')).toBeTruthy();
      expect(screen.getByText(/^Merged into Public Wall\. Its dives point there now/u)).toBeTruthy();
      expect(screen.queryByLabelText('Edit')).toBeNull();
      expect(screen.queryByLabelText('Hide…')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Open Public Wall'));
      expect(ctx.open).toHaveBeenCalledWith({ kind: 'place-page', placeKind: 'site', id: PUBLIC_ID });
    });

    it('still renders when the survivor has no name', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'merged', mergedInto: PUBLIC_ID, mergedIntoName: null }));
      await open();
      expect(screen.getByText(/^Merged into another place\./u)).toBeTruthy();
      expect(screen.getByLabelText('Open Unnamed site')).toBeTruthy();
    });

    it('offers no way to open a survivor it does not know', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(publicPlace({ status: 'merged', mergedInto: null }));
      await open();
      expect(screen.queryByLabelText(/^Open/u)).toBeNull();
    });
  });

  describe('a place in review', () => {
    it('is the review pane, with its own acts', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'pending' }));
      await open();
      await waitFor(() => expect(screen.getByLabelText('Approve')).toBeTruthy());
      expect(screen.getByLabelText('Reject…')).toBeTruthy();
      expect(screen.queryByLabelText('Hide…')).toBeNull();
    });
  });

  describe('loading', () => {
    it('a place that is gone says so, and tells the list', async () => {
      (fetchPlace as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = context();
      await render(<Pane ctx={ctx} />);
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });

    it('an unreachable server offers Try again', async () => {
      (fetchPlace as jest.Mock).mockRejectedValueOnce(new AdminCallError('admin_place', { message: 'down' }));
      await render(<Pane ctx={context()} />);
      await fireEvent.press(await screen.findByText('Try again'));
      await waitFor(() => expect(screen.getByText('Rt Example')).toBeTruthy());
    });
  });
});
