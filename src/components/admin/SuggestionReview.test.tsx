import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import {
  AdminCallError,
  applyEdit,
  fetchDiver,
  fetchPlace,
  fetchQueue,
  rejectEdit,
  type QueueItem,
} from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { aPlace, aQueueItem, agoIso, EDIT_ID, HOUR } from './adminFixtures';
import { SuggestionReview } from './SuggestionReview';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchPlace: jest.fn(),
  fetchQueue: jest.fn(),
  fetchDiver: jest.fn(),
  applyEdit: jest.fn(),
  rejectEdit: jest.fn(),
}));

const DIVER = {
  userId: 'user-1',
  email: 'ana@example.com',
  createdAt: null,
  approved: 2,
  published: 2,
  inReview: 0,
  notAdded: 0,
  suggestions: 5,
  suggestionsApplied: 3,
  suggestionsOpen: 1,
  reports: 0,
  trust: null,
  trusted: false,
  suspendedAt: null,
  note: null,
};

function suggestion(over: Partial<QueueItem> = {}): QueueItem {
  return aQueueItem({
    item: 'suggestion',
    editId: EDIT_ID,
    diver: 'user-1',
    createdAt: agoIso(2 * 24 * HOUR),
    note: 'The wall goes deeper than that.',
    proposed: { max_depth_m: 42, entry: ['boat', 'shore'], description: 'A vertical wall under the cape.' },
    current: { max_depth_m: 35, entry: ['boat'], description: 'A wall.' },
    ...over,
  });
}

beforeEach(() => {
  (fetchQueue as jest.Mock).mockResolvedValue([suggestion()]);
  (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'active' }));
  (fetchDiver as jest.Mock).mockResolvedValue(DIVER);
  (applyEdit as jest.Mock).mockResolvedValue(undefined);
  (rejectEdit as jest.Mock).mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

const refused = (code: string) => new AdminCallError('admin_x', { code });

function context(): AdminSlotContext {
  return { view: 'waiting', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn() };
}

function Pane({ ctx }: { ctx: AdminSlotContext }) {
  const [store] = useState(createOverlayStore);
  return (
    <AdminOverlayContext.Provider value={store}>
      <SuggestionReview item={{ placeKind: 'site', id: EDIT_ID }} ctx={ctx} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function open(ctx = context()) {
  await render(<Pane ctx={ctx} />);
  await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
  return ctx;
}

describe('SuggestionReview', () => {
  it('shows Field, Now and Suggested for only the fields the suggestion names, as the app words them', async () => {
    await open();
    expect(screen.getByText('Field')).toBeTruthy();
    expect(screen.getByText('Now')).toBeTruthy();
    expect(screen.getByText('Suggested')).toBeTruthy();
    expect(screen.getByText('Site depth')).toBeTruthy();
    expect(screen.getByText('Entry')).toBeTruthy();
    expect(screen.getByText('Description')).toBeTruthy();
    expect(screen.queryByText('Country')).toBeNull();
    expect(screen.getByText('A wall.')).toBeTruthy();
    expect(screen.getByText('A vertical wall under the cape.')).toBeTruthy();
    expect(screen.getByText(/^42\.0/u)).toBeTruthy();
    expect(screen.getByText(/^35\.0/u)).toBeTruthy();
    expect(screen.getByText('Boat')).toBeTruthy();
    expect(screen.getByText('Boat · Shore')).toBeTruthy();
  });

  it('draws a changed position as one row', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([
      suggestion({ proposed: { latitude: 43.1, longitude: 16.3 }, current: { latitude: 43.0571, longitude: 16.2318 } }),
    ]);
    await open();
    expect(screen.getByText('Position')).toBeTruthy();
    expect(screen.getByText('43.10000, 16.30000')).toBeTruthy();
    expect(screen.getByText('43.05710, 16.23180')).toBeTruthy();
  });

  it('shows an unknown field as raw text', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([
      suggestion({ proposed: { mystery_field: { a: 1 }, description: 'New' }, current: { description: 'Old' } }),
    ]);
    await open();
    expect(screen.getByText('mystery_field')).toBeTruthy();
    expect(screen.getByText('{"a":1}')).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
  });

  it('renders odd data without throwing: null proposed, null current, no note', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ proposed: null, current: null, note: null })]);
    await open();
    expect(screen.getByLabelText('Apply')).toBeTruthy();
  });

  it('draws a 2,000-character description whole', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([
      suggestion({ proposed: { description: 'x'.repeat(2000) }, current: { description: null } }),
    ]);
    await open();
    expect(screen.getByText('x'.repeat(2000))).toBeTruthy();
  });

  it('names a diver in the kicker, with the note and what they sent before', async () => {
    await open();
    expect(screen.getByText('Suggestion · site · from a diver')).toBeTruthy();
    expect(screen.getByText('From ana@example.com · 2 days ago')).toBeTruthy();
    expect(screen.getByText('The wall goes deeper than that.')).toBeTruthy();
    expect(screen.getByText('Diver’s note')).toBeTruthy();
    expect(screen.getByText('4 suggestions before · applied: 3')).toBeTruthy();
  });

  it('names a late edit by its creator, with the board’s line', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ origin: 'late edit' })]);
    await open();
    expect(screen.getByText('Suggestion · site · late edit by its creator')).toBeTruthy();
    expect(screen.getByText(/^Its creator changed it after you approved it/u)).toBeTruthy();
  });

  it('names the OpenStreetMap import: no diver, no note', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ origin: 'import', diverEmail: null, diver: null, note: null })]);
    await open();
    expect(screen.getByText('Suggestion · site · from the OpenStreetMap import')).toBeTruthy();
    expect(screen.getByText(/^OpenStreetMap changed these since the last import/u)).toBeTruthy();
    expect(screen.getByText(/^OpenStreetMap · import \d/u)).toBeTruthy();
    expect(screen.queryByText(/^From /u)).toBeNull();
    expect(screen.queryByText('Diver’s note')).toBeNull();
    expect(fetchDiver).not.toHaveBeenCalled();
  });

  it('says what was sent before in Czech without an agreement to break', async () => {
    setActiveLanguage('cs');
    (fetchDiver as jest.Mock).mockResolvedValue({ ...DIVER, suggestions: 5, suggestionsOpen: 1, suggestionsApplied: 1 });
    await open();
    expect(screen.getByText('Dříve 4 návrhy · použito: 1')).toBeTruthy();
    await cleanup();
    (fetchDiver as jest.Mock).mockResolvedValue({ ...DIVER, suggestions: 11, suggestionsOpen: 1, suggestionsApplied: 1 });
    await open();
    expect(screen.getByText('Dříve 10 návrhů · použito: 1')).toBeTruthy();
  });

  it('says the kicker in Czech', async () => {
    setActiveLanguage('cs');
    await open();
    expect(screen.getByText('Návrh opravy · lokalita · od potápěče')).toBeTruthy();
    expect(screen.getByText('Pole')).toBeTruthy();
    expect(screen.getByLabelText('Použít')).toBeTruthy();
    expect(screen.getByLabelText('Upravit a použít')).toBeTruthy();
    expect(screen.getByLabelText('Zamítnout')).toBeTruthy();
  });

  describe('Apply and Reject', () => {
    it('Apply sends the diver’s own values (null) and the item leaves', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Apply'));
      await waitFor(() => expect(applyEdit).toHaveBeenCalledWith({}, 'site', EDIT_ID, null));
      await waitFor(() => expect(screen.getByText(/^Applied\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Apply')).toBeNull();
      expect(screen.queryByLabelText('Reject')).toBeNull();
    });

    it('Apply runs once on a double press', async () => {
      await open();
      await doubleTap(screen.getByLabelText('Apply'));
      await waitFor(() => expect(applyEdit).toHaveBeenCalledTimes(1));
    });

    it('Reject calls rejectEdit', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() => expect(rejectEdit).toHaveBeenCalledWith({}, 'site', EDIT_ID));
      await waitFor(() => expect(screen.getByText(/^Rejected\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });

    it('says it is no longer there when the act is answered P0002', async () => {
      (applyEdit as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Apply'));
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Apply')).toBeNull();
    });

    it('explains a 55000 from the queue now: decided meanwhile, so it leaves', async () => {
      (applyEdit as jest.Mock).mockRejectedValue(refused('55000'));
      const ctx = await open();
      (fetchQueue as jest.Mock).mockResolvedValue([]);
      await fireEvent.press(screen.getByLabelText('Apply'));
      await waitFor(() => expect(screen.getByText('Not applied: it was decided meanwhile, so it has left the list.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Reject')).toBeNull();
    });

    it('a 55000 with the item still queued says it changed, and keeps the acts', async () => {
      (rejectEdit as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() =>
        expect(screen.getByText('Not rejected: it changed meanwhile. Look at it again, then decide.')).toBeTruthy(),
      );
      expect(screen.getByLabelText('Reject')).toBeTruthy();
    });

    it('a value the server does not take shows its own line and keeps the acts', async () => {
      (applyEdit as jest.Mock).mockRejectedValue(refused('22023'));
      await open();
      await fireEvent.press(screen.getByLabelText('Apply'));
      await waitFor(() => expect(screen.getByText('The server doesn’t take that.')).toBeTruthy());
      expect(screen.getByLabelText('Apply')).toBeTruthy();
    });
  });

  describe('a place that is not live', () => {
    it('merged: says so and offers only Reject', async () => {
      (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ placeStatus: 'merged' })]);
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged', mergedIntoName: 'Rt Other' }));
      await open();
      expect(screen.getByText(/merged into Rt Other/u)).toBeTruthy();
      expect(screen.queryByLabelText('Apply')).toBeNull();
      expect(screen.queryByLabelText('Change, then apply')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() => expect(rejectEdit).toHaveBeenCalledWith({}, 'site', EDIT_ID));
    });

    it('hidden: says so and offers only Reject', async () => {
      (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ placeStatus: 'hidden' })]);
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'hidden' }));
      await open();
      expect(screen.getByText(/is hidden/u)).toBeTruthy();
      expect(screen.queryByLabelText('Apply')).toBeNull();
      expect(screen.getByLabelText('Reject')).toBeTruthy();
    });

    it('gone: the pane still loads, says so and offers only Reject', async () => {
      (fetchPlace as jest.Mock).mockRejectedValue(refused('P0002'));
      await open();
      expect(screen.getByText(/is gone/u)).toBeTruthy();
      expect(screen.queryByLabelText('Apply')).toBeNull();
      expect(screen.getByLabelText('Reject')).toBeTruthy();
    });

    it('a 55000 on Apply words it from the place’s state now', async () => {
      (applyEdit as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ placeStatus: 'merged' })]);
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged', mergedIntoName: 'Rt Other' }));
      await fireEvent.press(screen.getByLabelText('Apply'));
      await waitFor(() => expect(screen.getByText('Not applied: the place was merged into another meanwhile.')).toBeTruthy());
      await waitFor(() => expect(screen.queryByLabelText('Apply')).toBeNull());
    });
  });

  describe('Change, then apply', () => {
    it('seeds the editor with the diver’s values and sends the admin’s values of the suggestion’s keys', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Change, then apply'));
      expect(screen.getByText(/^You start from the diver’s values/u)).toBeTruthy();
      expect(screen.getByLabelText('Description').props.value).toBe('A vertical wall under the cape.');
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall, sea fans from 25 m.');
      await fireEvent.press(screen.getByLabelText('Apply your values'));
      await waitFor(() =>
        expect(applyEdit).toHaveBeenCalledWith({}, 'site', EDIT_ID, {
          max_depth_m: 42,
          entry: ['boat', 'shore'],
          description: 'A wall, sea fans from 25 m.',
        }),
      );
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/^Applied\./u)).toBeTruthy();
    });

    it('draws Field · Now · Yours for exactly the suggestion’s keys, with no control for another field', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Change, then apply'));
      expect(screen.getByText('Yours')).toBeTruthy();
      expect(screen.getByText('Now')).toBeTruthy();
      expect(screen.getByText('A wall.')).toBeTruthy();
      expect(screen.queryByLabelText('Name')).toBeNull();
      expect(screen.queryByLabelText('Country')).toBeNull();
      expect(screen.getByLabelText('Description')).toBeTruthy();
    });

    it('keeps Apply your values disabled until a Yours value differs from the diver’s', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Change, then apply'));
      expect(screen.getByLabelText('Apply your values').props.accessibilityState.disabled).toBe(true);
      await fireEvent.changeText(screen.getByLabelText('Description'), 'Mine');
      expect(screen.getByLabelText('Apply your values').props.accessibilityState.disabled).toBe(false);
    });

    it('Cancel goes back to the table', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Change, then apply'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Apply')).toBeTruthy();
      expect(applyEdit).not.toHaveBeenCalled();
    });

    async function applyYoursRefused() {
      (applyEdit as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      await fireEvent.press(screen.getByLabelText('Change, then apply'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'Mine');
    }

    it('a 55000 with the place still live keeps the editor and what was typed', async () => {
      await applyYoursRefused();
      await fireEvent.press(screen.getByLabelText('Apply your values'));
      await waitFor(() => expect(screen.getByText('Not applied: it changed meanwhile. Look at it again, then decide.')).toBeTruthy());
      await waitFor(() => expect(fetchPlace).toHaveBeenCalledTimes(2));
      expect(screen.getByLabelText('Description').props.value).toBe('Mine');
      expect(screen.queryByLabelText('Reject')).toBeNull();
    });

    it('a 55000 with the place merged meanwhile closes the editor and leaves only Reject', async () => {
      await applyYoursRefused();
      (fetchQueue as jest.Mock).mockResolvedValue([suggestion({ placeStatus: 'merged' })]);
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged', mergedIntoName: 'Rt Other' }));
      await fireEvent.press(screen.getByLabelText('Apply your values'));
      await waitFor(() => expect(screen.getByText('Not applied: the place was merged into another meanwhile.')).toBeTruthy());
      await waitFor(() => expect(screen.getByLabelText('Reject')).toBeTruthy());
      expect(screen.queryByLabelText('Apply your values')).toBeNull();
      expect(screen.queryByLabelText('Apply')).toBeNull();
      expect(screen.queryByLabelText('Change, then apply')).toBeNull();
    });

    it('a 55000 with the place gone meanwhile closes the editor and leaves only Reject', async () => {
      await applyYoursRefused();
      (fetchPlace as jest.Mock).mockRejectedValue(refused('P0002'));
      await fireEvent.press(screen.getByLabelText('Apply your values'));
      await waitFor(() => expect(screen.getByText(/is gone/u)).toBeTruthy());
      await waitFor(() => expect(screen.getByLabelText('Reject')).toBeTruthy());
      expect(screen.queryByLabelText('Apply your values')).toBeNull();
      expect(screen.queryByLabelText('Apply')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Reject'));
      await waitFor(() => expect(rejectEdit).toHaveBeenCalledWith({}, 'site', EDIT_ID));
    });
  });

  it('an item that is not in the queue is no longer there', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([]);
    const ctx = context();
    await render(<Pane ctx={ctx} />);
    await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
    expect(ctx.changed).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Apply')).toBeNull();
  });
});
