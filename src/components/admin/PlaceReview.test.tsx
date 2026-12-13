import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import {
  AdminCallError,
  approvePlace,
  fetchDiver,
  fetchPlace,
  fetchQueue,
  markResearch,
  rejectPlace,
  unmarkResearch,
  type AdminPlace,
} from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { DiveMap } from '../DiveMap';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { aPlace, aQueueItem, agoIso, HOUR, PUBLIC_ID, REVIEW_ID, SITE_ID } from './adminFixtures';
import { PlaceReview } from './PlaceReview';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchPlace: jest.fn(),
  fetchQueue: jest.fn(),
  fetchDiver: jest.fn(),
  approvePlace: jest.fn(),
  rejectPlace: jest.fn(),
  markResearch: jest.fn(),
  unmarkResearch: jest.fn(),
  mergePlace: jest.fn(),
  searchPlaces: jest.fn(),
}));

const DIVER = {
  userId: 'user-1',
  email: 'ana@example.com',
  createdAt: null,
  approved: 2,
  published: 2,
  inReview: 1,
  notAdded: 0,
  suggestions: 0,
  suggestionsApplied: 0,
  suggestionsOpen: 0,
  reports: 0,
  trust: null,
  trusted: false,
  suspendedAt: null,
  note: null,
};

beforeEach(() => {
  (fetchPlace as jest.Mock).mockResolvedValue(aPlace());
  (fetchQueue as jest.Mock).mockResolvedValue([aQueueItem()]);
  (fetchDiver as jest.Mock).mockResolvedValue(DIVER);
});

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

const changed = (code: string) => new AdminCallError('admin_x', { code });

function context(): AdminSlotContext {
  return { view: 'waiting', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn() };
}

/** The pane as the area mounts it, with the overlay the dialog is drawn through. */
function Pane({ ctx, kind = 'site', id = SITE_ID }: { ctx: AdminSlotContext; kind?: 'site' | 'center'; id?: string }) {
  const [store] = useState(createOverlayStore);
  return (
    <AdminOverlayContext.Provider value={store}>
      <PlaceReview item={{ placeKind: kind, id }} ctx={ctx} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function open(ctx = context(), place: AdminPlace = aPlace(), kind: 'site' | 'center' = 'site') {
  (fetchPlace as jest.Mock).mockResolvedValue(place);
  await render(<Pane ctx={ctx} kind={kind} />);
  await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
  return ctx;
}

describe('PlaceReview', () => {
  it('shows who sent it and their record, the neighbours with state and distance, and the fields', async () => {
    await open();
    expect(screen.getByText('New site · in review')).toBeTruthy();
    expect(screen.getByText('From ana@example.com · 3 days ago')).toBeTruthy();
    expect(screen.getByText('2 places approved before · none not added')).toBeTruthy();
    expect(screen.getByText('Within 2 km')).toBeTruthy();
    expect(screen.getByText('Other Cape')).toBeTruthy();
    expect(screen.getByText('in review · another diver')).toBeTruthy();
    expect(screen.getByText('120 m')).toBeTruthy();
    expect(screen.getByText('Public Wall')).toBeTruthy();
    expect(screen.getByText('public')).toBeTruthy();
    expect(screen.getByText('380 m')).toBeTruthy();
    expect(screen.getByText('Country')).toBeTruthy();
    expect(screen.getByText('A wall on the south-west point.')).toBeTruthy();
    expect(screen.getByText('43.05710, 16.23180')).toBeTruthy();
    expect(screen.getByText('Wall · Reef')).toBeTruthy();
    expect(screen.getByText(/^32\.0/u)).toBeTruthy();
  });

  it('draws the map with this place as the pin and the neighbours, the one in review hollow', async () => {
    await open();
    const props = (DiveMap as unknown as jest.Mock).mock.calls.at(-1)?.[0];
    expect(props.pin).toEqual({ latitude: 43.0571, longitude: 16.2318 });
    expect(props.marks).toEqual([
      expect.objectContaining({ kind: 'community', key: REVIEW_ID, inReview: true }),
      expect.objectContaining({ kind: 'community', key: PUBLIC_ID }),
    ]);
    expect(props.marks[1]).not.toHaveProperty('inReview');
  });

  it('draws a centre’s neighbours as squares', async () => {
    await open(context(), aPlace({ kind: 'center' }), 'center');
    const props = (DiveMap as unknown as jest.Mock).mock.calls.at(-1)?.[0];
    expect(props.marks.map((m: { kind: string }) => m.kind)).toEqual(['centers', 'centers']);
  });

  it('shows a past rejection with its note, and the research mark and the listed word', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([aQueueItem({ flagged: true })]);
    await open(
      context(),
      aPlace({
        rejectedAt: agoIso(300 * HOUR),
        rejectionNote: 'The pin was on the beach.',
        researchRequestedAt: agoIso(5 * HOUR),
      }),
    );
    expect(screen.getByText(/^Not added on .+\. Your note then: “The pin was on the beach\.”$/u)).toBeTruthy();
    expect(screen.getByText(/^Marked for research on /u)).toBeTruthy();
    expect(screen.getByText(/Its text holds a word from your list/u)).toBeTruthy();
    for (const mark of ['Listed word', 'Not added before', 'Marked for research']) expect(screen.getByText(mark)).toBeTruthy();
    expect(screen.getByLabelText('Unmark')).toBeTruthy();
    expect(screen.queryByLabelText('Research first')).toBeNull();
  });

  it('says a past rejection without a note', async () => {
    await open(context(), aPlace({ rejectedAt: agoIso(300 * HOUR) }));
    expect(screen.getByText(/^Not added on .+\.$/u)).toBeTruthy();
  });

  it('draws without a record, without a position, without a name, and with ragged fields', async () => {
    (fetchDiver as jest.Mock).mockRejectedValue(new Error('x'));
    (fetchQueue as jest.Mock).mockRejectedValue(new Error('x'));
    await open(
      context(),
      aPlace({
        creatorEmail: null,
        createdBy: 'user-1',
        createdAt: null,
        fields: { description: 'x'.repeat(2000), entry: 5, site_types: [null, 3], unknown_field: { a: 1 }, latitude: 'north' },
        nearby: [{ id: 'n', name: null, status: null, distanceM: Number.NaN, position: null }],
      }),
    );
    expect(screen.getAllByText('Unnamed site')).toHaveLength(2); // the title, and the neighbour with no name
    expect(screen.getByText('From a diver')).toBeTruthy();
    expect(screen.getByText('This place has no position, so there is no map.')).toBeTruthy();
    expect(DiveMap as unknown as jest.Mock).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Approve')).toBeTruthy();
  });

  describe('Approve', () => {
    it('approves, says so and lets the list drop it', async () => {
      (approvePlace as jest.Mock).mockResolvedValue(undefined);
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() => expect(screen.getByText('Approved. It is public now and has left the list.')).toBeTruthy());
      expect(approvePlace).toHaveBeenCalledWith({}, 'site', SITE_ID);
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Approve')).toBeNull();
    });

    it('calls once on a double press', async () => {
      (approvePlace as jest.Mock).mockResolvedValue(undefined);
      await open();
      await doubleTap(screen.getByLabelText('Approve'));
      await waitFor(() => expect(screen.getByText(/^Approved\./u)).toBeTruthy());
      expect(approvePlace).toHaveBeenCalledTimes(1);
    });

    it('says taken back meanwhile, and the item leaves the list', async () => {
      (approvePlace as jest.Mock).mockRejectedValue(changed('55000'));
      const ctx = await open();
      (fetchPlace as jest.Mock).mockRejectedValue(changed('P0002'));
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() =>
        expect(screen.getByText('Not approved: its creator took it back before you did, so it has left the list.')).toBeTruthy(),
      );
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Approve')).toBeNull();
      expect(screen.queryByText('It changed meanwhile, so nothing was done.')).toBeNull();
    });

    it('says it is no longer there when the act itself is answered P0002', async () => {
      (approvePlace as jest.Mock).mockRejectedValue(changed('P0002'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(fetchPlace).toHaveBeenCalledTimes(1);
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Approve')).toBeNull();
    });

    it('says already public, or merged meanwhile', async () => {
      (approvePlace as jest.Mock).mockRejectedValue(changed('55000'));
      const ctx = await open();
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'active' }));
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() => expect(screen.getByText('Not approved: it is public already, so it has left the list.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      await cleanup();
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace());
      await render(<Pane ctx={context()} />);
      await waitFor(() => expect(screen.getByLabelText('Approve')).toBeTruthy());
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged' }));
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() =>
        expect(screen.getByText('Not approved: it was merged into another place meanwhile, so it has left the list.')).toBeTruthy(),
      );
    });

    it('says a place with no position cannot be approved, and keeps it', async () => {
      (approvePlace as jest.Mock).mockRejectedValue(changed('55000'));
      const ctx = await open();
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ fields: { name: 'Rt Example' } }));
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() =>
        expect(screen.getByText('Not approved: it has no position, and a place needs one to be public.')).toBeTruthy(),
      );
      expect(ctx.changed).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Approve')).toBeTruthy();
    });

    it('says what changed when it still is in review with a position', async () => {
      (approvePlace as jest.Mock).mockRejectedValue(changed('55000'));
      await open();
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() =>
        expect(screen.getByText('Not approved: it changed meanwhile. Look at it again, then decide.')).toBeTruthy(),
      );
    });

    it('says a refusal it has words for, and a server it cannot reach', async () => {
      (approvePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_approve_place', { message: 'Failed to fetch' }));
      await open();
      await fireEvent.press(screen.getByLabelText('Approve'));
      await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
      expect(screen.getByLabelText('Approve')).toBeTruthy();
    });
  });

  describe('Reject…', () => {
    it('asks, counts the note as it is typed, and sends it', async () => {
      (rejectPlace as jest.Mock).mockResolvedValue(undefined);
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Reject…'));
      expect(screen.getByText('Reject Rt Example?')).toBeTruthy();
      const field = screen.getByLabelText('Note for the diver · optional');
      expect(screen.getByText('0 / 500')).toBeTruthy();
      for (const typed of ['P', 'Pl', 'Ple', 'Plea', 'Please move it']) {
        await fireEvent.changeText(field, typed);
        expect(screen.getByLabelText('Note for the diver · optional').props.value).toBe(typed);
        expect(screen.getByText(`${typed.length} / 500`)).toBeTruthy();
      }
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() => expect(screen.getByText(/^Rejected\./u)).toBeTruthy());
      expect(rejectPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, 'Please move it');
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Reject Rt Example?')).toBeNull();
    });

    it('sends null for a blank note', async () => {
      (rejectPlace as jest.Mock).mockResolvedValue(undefined);
      await open();
      await fireEvent.press(screen.getByLabelText('Reject…'));
      await fireEvent.changeText(screen.getByLabelText('Note for the diver · optional'), '   ');
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() => expect(rejectPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, null));
    });

    it('stops the note at 500 characters', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Reject…'));
      await fireEvent.changeText(screen.getByLabelText('Note for the diver · optional'), 'x'.repeat(600));
      expect(screen.getByText('500 / 500')).toBeTruthy();
    });

    it('rejects once on a double press', async () => {
      (rejectPlace as jest.Mock).mockResolvedValue(undefined);
      await open();
      await fireEvent.press(screen.getByLabelText('Reject…'));
      await doubleTap(screen.getByLabelText('Reject'));
      await waitFor(() => expect(screen.getByText(/^Rejected\./u)).toBeTruthy());
      expect(rejectPlace).toHaveBeenCalledTimes(1);
    });

    it('cancels without a call, and asks afresh with an empty note', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Reject…'));
      await fireEvent.changeText(screen.getByLabelText('Note for the diver · optional'), 'abc');
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.queryByText('Reject Rt Example?')).toBeNull();
      expect(rejectPlace).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByLabelText('Reject…'));
      expect(screen.getByText('0 / 500')).toBeTruthy();
    });

    it('says not rejected when its creator took it back', async () => {
      (rejectPlace as jest.Mock).mockRejectedValue(changed('55000'));
      const ctx = await open();
      (fetchPlace as jest.Mock).mockRejectedValue(changed('P0002'));
      await fireEvent.press(screen.getByLabelText('Reject…'));
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() =>
        expect(screen.getByText('Not rejected: its creator took it back before you did, so it has left the list.')).toBeTruthy(),
      );
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });
  });

  describe('Research first', () => {
    it('marks a site, then offers Unmark', async () => {
      (markResearch as jest.Mock).mockResolvedValue(undefined);
      const ctx = await open();
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ researchRequestedAt: agoIso(HOUR) }));
      await fireEvent.press(screen.getByLabelText('Research first'));
      expect(markResearch).toHaveBeenCalledWith({}, SITE_ID);
      await waitFor(() => expect(screen.getByLabelText('Unmark')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });

    it('unmarks', async () => {
      (unmarkResearch as jest.Mock).mockResolvedValue(undefined);
      await open(context(), aPlace({ researchRequestedAt: agoIso(HOUR) }));
      await fireEvent.press(screen.getByLabelText('Unmark'));
      expect(unmarkResearch).toHaveBeenCalledWith({}, SITE_ID);
    });

    it('is not offered for a centre', async () => {
      await open(context(), aPlace({ kind: 'center', fields: { latitude: 43.05, longitude: 16.23 } }), 'center');
      expect(screen.queryByLabelText('Research first')).toBeNull();
      expect(screen.getByLabelText('Approve')).toBeTruthy();
      expect(screen.getByText('New centre · in review')).toBeTruthy();
      expect(screen.getByText('Unnamed centre')).toBeTruthy();
    });
  });

  describe('Merge into…', () => {
    it('opens the chooser with the place’s neighbours, and drops back on Cancel', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Merge into…'));
      expect(screen.getByText('Merge into')).toBeTruthy();
      expect(screen.getByLabelText('Public Wall')).toBeTruthy();
      // the place's own header and map stay above the chooser
      expect(screen.getByText('Rt Example')).toBeTruthy();
      expect((DiveMap as unknown as jest.Mock).mock.calls.length).toBeGreaterThan(0);
      expect(screen.queryByLabelText('Approve')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Approve')).toBeTruthy();
    });

    it('merges, says so and lets the list drop it', async () => {
      const { mergePlace } = jest.requireMock('../../cloud/admin');
      mergePlace.mockResolvedValue(0);
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Merge into…'));
      await fireEvent.press(screen.getByLabelText('Public Wall'));
      await fireEvent.press(screen.getByLabelText('Merge into Public Wall…'));
      expect(screen.getByText(/The 1 dive logged there points at Public Wall/u)).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Merge'));
      await waitFor(() => expect(screen.getByText(/^Merged\./u)).toBeTruthy());
      expect(mergePlace).toHaveBeenCalledWith({}, 'site', SITE_ID, PUBLIC_ID);
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });

    it('tells the chooser how many places were merged into this one before', async () => {
      await open(context(), aPlace({ dives: 3, mergedHere: [{ id: 'm1', name: 'Old' }, { id: 'm2', name: null }] }));
      await fireEvent.press(screen.getByLabelText('Merge into…'));
      await fireEvent.press(screen.getByLabelText('Public Wall'));
      await fireEvent.press(screen.getByLabelText('Merge into Public Wall…'));
      expect(screen.getByText(/2 places merged into it before go with it\./u)).toBeTruthy();
    });
  });

  it('takes the place’s acts away once a merge says it has left', async () => {
    const { mergePlace } = jest.requireMock('../../cloud/admin');
    mergePlace.mockRejectedValue(changed('55000'));
    const ctx = await open();
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged' }));
    await fireEvent.press(screen.getByLabelText('Merge into…'));
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    await fireEvent.press(screen.getByLabelText('Merge into Public Wall…'));
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() =>
      expect(screen.getByText('Not merged: it was merged into another place meanwhile, so it has left the list.')).toBeTruthy(),
    );
    expect(ctx.changed).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Approve')).toBeNull();
    expect(screen.queryByLabelText('Merge into…')).toBeNull();
  });

  it('says the dates in Czech with one full stop', async () => {
    setActiveLanguage('cs');
    (fetchQueue as jest.Mock).mockResolvedValue([aQueueItem()]);
    (fetchPlace as jest.Mock).mockResolvedValue(
      aPlace({ rejectedAt: '2026-12-02T12:00:00Z', rejectionNote: 'Pin je na pláži.', researchRequestedAt: '2026-12-05T12:00:00Z' }),
    );
    await render(<Pane ctx={context()} />);
    await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
    const rejected = screen.getByText(/^Nepřidáno /u).props.children as string;
    const marked = screen.getByText(/^Označeno k prozkoumání /u).props.children as string;
    expect(rejected).toMatch(/^Nepřidáno \d+\. \d+\. Vaše tehdejší poznámka: „Pin je na pláži\.“$/u);
    expect(marked).toMatch(/^Označeno k prozkoumání \d+\. \d+\. Zůstává v kontrole/u);
    expect(rejected + marked).not.toContain('..');
  });

  it('says it is not in review any more, with no acts', async () => {
    await open(context(), aPlace({ status: 'active' }));
    expect(screen.getByText('It is not in review any more.')).toBeTruthy();
    expect(screen.queryByLabelText('Approve')).toBeNull();
  });

  it('says it is gone, and lets the list drop it', async () => {
    (fetchPlace as jest.Mock).mockRejectedValue(changed('P0002'));
    const ctx = context();
    await render(<Pane ctx={ctx} />);
    await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
    expect(ctx.changed).toHaveBeenCalledTimes(1);
  });

  it('shows the ring and its own words while the read is on its way, and no ring once it is refused', async () => {
    let answer: (value: unknown) => void = () => {};
    (fetchPlace as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await render(<Pane ctx={context()} />);
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    expect(screen.getByLabelText(/^Loading/u)).toBeTruthy();
    await act(async () => answer(undefined));
    await cleanup();
    (fetchPlace as jest.Mock).mockRejectedValueOnce(new AdminCallError('admin_place', { message: 'Failed to fetch' }));
    await render(<Pane ctx={context()} />);
    await waitFor(() => expect(screen.getByLabelText('Try again')).toBeTruthy());
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('rings only the button whose act is on its way and dims the others', async () => {
    let finish: () => void = () => {};
    (approvePlace as jest.Mock).mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await open();
    await fireEvent.press(screen.getByLabelText('Approve'));
    expect(screen.getAllByTestId('busy-ring')).toHaveLength(1);
    expect(screen.getByLabelText('Reject…').props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    expect(screen.getByLabelText('Approve').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await act(async () => finish());
  });

  it('keeps the ring on the pressed button while the explaining read is on its way', async () => {
    (approvePlace as jest.Mock).mockRejectedValue(changed('55000'));
    await open();
    let answer: (place: AdminPlace) => void = () => {};
    (fetchPlace as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByLabelText('Approve'));
    await waitFor(() => expect(fetchPlace).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId('busy-ring')).toHaveLength(1);
    expect(screen.getByLabelText('Approve').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await act(async () => answer(aPlace()));
  });

  it('says it could not reach the server and asks again', async () => {
    (fetchPlace as jest.Mock).mockRejectedValueOnce(new AdminCallError('admin_place', { message: 'Failed to fetch' }));
    await render(<Pane ctx={context()} />);
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText('Rt Example')).toBeTruthy());
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    await render(<Pane ctx={context()} />);
    await waitFor(() => expect(screen.getByText('Nová lokalita · v kontrole')).toBeTruthy());
    expect(screen.getByText('Od ana@example.com · před 3 dny')).toBeTruthy();
    expect(screen.getByText('Dříve schválena 2 místa · žádné nepřidané')).toBeTruthy();
    expect(screen.getByLabelText('Schválit')).toBeTruthy();
    expect(screen.getByLabelText('Sloučit do…')).toBeTruthy();
    expect(screen.getByLabelText('Zamítnout…')).toBeTruthy();
    expect(screen.getByLabelText('Nejdřív prozkoumat')).toBeTruthy();
    expect(screen.getByText('Do 2 km')).toBeTruthy();
  });
});
