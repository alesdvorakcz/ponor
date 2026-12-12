import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import {
  AdminCallError,
  closeReport,
  editPlace,
  fetchPlace,
  fetchQueue,
  hidePlace,
  type QueueItem,
} from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { aPlace, aQueueItem, agoIso, EDIT_ID, HOUR, SITE_ID } from './adminFixtures';
import { ReportReview } from './ReportReview';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchPlace: jest.fn(),
  fetchQueue: jest.fn(),
  closeReport: jest.fn(),
  editPlace: jest.fn(),
  hidePlace: jest.fn(),
}));

function report(over: Partial<QueueItem> = {}): QueueItem {
  return aQueueItem({
    item: 'report',
    editId: EDIT_ID,
    createdAt: agoIso(HOUR * 24),
    reason: 'personal',
    note: 'The description has a private number in it.',
    diverEmail: 'pat@example.net',
    placeStatus: 'active',
    ...over,
  });
}

beforeEach(() => {
  (fetchQueue as jest.Mock).mockResolvedValue([report()]);
  (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'active', dives: 14, openSuggestions: 1 }));
  (closeReport as jest.Mock).mockResolvedValue(undefined);
  (editPlace as jest.Mock).mockResolvedValue(undefined);
  (hidePlace as jest.Mock).mockResolvedValue(undefined);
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
      <ReportReview item={{ placeKind: 'site', id: EDIT_ID }} ctx={ctx} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function open(ctx = context()) {
  await render(<Pane ctx={ctx} />);
  await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
  return ctx;
}

describe('ReportReview', () => {
  it('shows the reason, the note, the reporter and the place’s fields', async () => {
    await open();
    expect(screen.getByText('Report · site · Personal details')).toBeTruthy();
    expect(screen.getByText('Rt Example')).toBeTruthy();
    expect(screen.getByText('From pat@example.net · 1 day ago')).toBeTruthy();
    expect(screen.getByText('Their note')).toBeTruthy();
    expect(screen.getByText('The description has a private number in it.')).toBeTruthy();
    expect(screen.getByText('The place')).toBeTruthy();
    expect(screen.getByText('A wall on the south-west point.')).toBeTruthy();
    expect(screen.getByLabelText('Clean the text')).toBeTruthy();
    expect(screen.getByLabelText('Hide the site…')).toBeTruthy();
    expect(screen.getByLabelText('Dismiss')).toBeTruthy();
    expect(screen.queryByLabelText('Close as done')).toBeNull();
  });

  it('renders a report with no reporter, no note, an unknown reason', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([report({ diverEmail: null, note: null, reason: 'strange', createdAt: null })]);
    await open();
    expect(screen.getByText('Report · site')).toBeTruthy();
    expect(screen.getByText('From a diver')).toBeTruthy();
    expect(screen.getByLabelText('Dismiss')).toBeTruthy();
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    await open();
    expect(screen.getByText('Nahlášení · lokalita · Osobní údaje')).toBeTruthy();
    expect(screen.getByLabelText('Vyčistit text')).toBeTruthy();
    expect(screen.getByLabelText('Skrýt lokalitu…')).toBeTruthy();
    expect(screen.getByLabelText('Ponechat beze změny')).toBeTruthy();
  });

  describe('Dismiss', () => {
    it('closes the report as dismissed', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Dismiss'));
      await waitFor(() => expect(closeReport).toHaveBeenCalledWith({}, EDIT_ID, 'dismissed'));
      await waitFor(() => expect(screen.getByText(/^Dismissed\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Dismiss')).toBeNull();
    });

    it('runs once on a double press', async () => {
      await open();
      await doubleTap(screen.getByLabelText('Dismiss'));
      await waitFor(() => expect(closeReport).toHaveBeenCalledTimes(1));
    });

    it('closed meanwhile (55000) leaves, said from the queue now', async () => {
      (closeReport as jest.Mock).mockRejectedValue(refused('55000'));
      const ctx = await open();
      (fetchQueue as jest.Mock).mockResolvedValue([]);
      await fireEvent.press(screen.getByLabelText('Dismiss'));
      await waitFor(() =>
        expect(screen.getByText('Not dismissed: the report was closed meanwhile, so it has left the list.')).toBeTruthy(),
      );
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Clean the text')).toBeNull();
    });

    it.each([
      ['hidden', 'Not dismissed: the place was hidden meanwhile.'],
      ['merged', 'Not dismissed: the place was merged into another meanwhile.'],
    ])('a 55000 with the report still queued says the place was %s meanwhile', async (status, said) => {
      (closeReport as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      (fetchQueue as jest.Mock).mockResolvedValue([report({ placeStatus: status })]);
      await fireEvent.press(screen.getByLabelText('Dismiss'));
      await waitFor(() => expect(screen.getByText(said)).toBeTruthy());
      expect(screen.queryByText(/changed meanwhile/u)).toBeNull();
    });

    it('P0002 says it is no longer there', async () => {
      (closeReport as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Dismiss'));
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });
  });

  describe('Clean the text', () => {
    it('edits the place, then closes the report as acted', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Clean the text'));
      expect(screen.getByText(/^Change what should not be public/u)).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall.');
      await fireEvent.press(screen.getByLabelText('Save and close the report'));
      await waitFor(() => expect(closeReport).toHaveBeenCalledWith({}, EDIT_ID, 'acted'));
      expect(editPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, { description: 'A wall.' });
      await waitFor(() => expect(screen.getByText(/^Saved\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalled();
    });

    it('closes nothing when the edit is refused', async () => {
      (editPlace as jest.Mock).mockRejectedValue(refused('22001'));
      await open();
      await fireEvent.press(screen.getByLabelText('Clean the text'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall.');
      await fireEvent.press(screen.getByLabelText('Save and close the report'));
      await waitFor(() => expect(screen.getByText('The server doesn’t take that.')).toBeTruthy());
      expect(closeReport).not.toHaveBeenCalled();
    });

    it('keeps the editor and what was typed when the edit is refused', async () => {
      (editPlace as jest.Mock).mockRejectedValue(refused('22001'));
      await open();
      await fireEvent.press(screen.getByLabelText('Clean the text'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'Typed words.');
      await fireEvent.press(screen.getByLabelText('Save and close the report'));
      await waitFor(() => expect(screen.getByText('The server doesn’t take that.')).toBeTruthy());
      expect(screen.getByLabelText('Description').props.value).toBe('Typed words.');
      expect(screen.getByLabelText('Save and close the report')).toBeTruthy();
    });

    it('says so when the edit stays but the close is refused', async () => {
      (closeReport as jest.Mock).mockRejectedValue(refused('unreachable-code'));
      await open();
      await fireEvent.press(screen.getByLabelText('Clean the text'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall.');
      await fireEvent.press(screen.getByLabelText('Save and close the report'));
      await waitFor(() =>
        expect(screen.getByText('Saved, but the report is still open: Couldn’t reach the server, so nothing changed.')).toBeTruthy(),
      );
      expect(editPlace).toHaveBeenCalledTimes(1);
    });

    it('Cancel goes back', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Clean the text'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Dismiss')).toBeTruthy();
      expect(editPlace).not.toHaveBeenCalled();
    });
  });

  describe('Hide…', () => {
    it('asks first, says it does not erase the text, and hides on confirm', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Hide the site…'));
      expect(screen.getByText('Hide Rt Example?')).toBeTruthy();
      expect(screen.getByText(/does not erase its text/u)).toBeTruthy();
      expect(screen.getByText(/14 dives logged there keep its name/u)).toBeTruthy();
      expect(screen.getByText(/Its 1 open suggestion is rejected/u)).toBeTruthy();
      expect(hidePlace).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByLabelText('Hide'));
      await waitFor(() => expect(hidePlace).toHaveBeenCalledWith({}, 'site', SITE_ID));
      expect(closeReport).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByText(/^Hidden\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Dismiss')).toBeNull();
    });

    it('Cancel in the dialog hides nothing', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Hide the site…'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(hidePlace).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Dismiss')).toBeTruthy();
    });

    it('a place gone meanwhile says it is no longer there', async () => {
      (hidePlace as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Hide the site…'));
      await fireEvent.press(screen.getByLabelText('Hide'));
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });
  });

  describe('a place that can no longer be acted on', () => {
    it.each([
      ['hidden', 'This place is hidden. Nothing more to do here.'],
      ['merged', 'This place was merged into another. Nothing more to do here.'],
    ])('a %s place shows only Close as done', async (status, line) => {
      (fetchQueue as jest.Mock).mockResolvedValue([report({ placeStatus: status })]);
      (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status }));
      await open();
      expect(screen.getByText(line)).toBeTruthy();
      expect(screen.getByLabelText('Close as done')).toBeTruthy();
      expect(screen.queryByLabelText('Clean the text')).toBeNull();
      expect(screen.queryByLabelText('Dismiss')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Close as done'));
      await waitFor(() => expect(closeReport).toHaveBeenCalledWith({}, EDIT_ID, 'acted'));
    });

    it('a place that is gone (no name, no place) shows only Close as done', async () => {
      (fetchQueue as jest.Mock).mockResolvedValue([report({ placeStatus: null, name: null })]);
      (fetchPlace as jest.Mock).mockRejectedValue(refused('P0002'));
      await open();
      expect(screen.getByText('This place is gone. Nothing more to do here.')).toBeTruthy();
      expect(screen.getByLabelText('Close as done')).toBeTruthy();
      expect(screen.queryByLabelText('Hide the site…')).toBeNull();
    });
  });

  it('a report that is not in the queue is no longer there', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([]);
    const ctx = context();
    await render(<Pane ctx={ctx} />);
    await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
    expect(ctx.changed).toHaveBeenCalledTimes(1);
  });

  it('hides the centre in its own words', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue([report({ kind: 'center' })]);
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ kind: 'center', status: 'active' }));
    await render(
      <ReportReview item={{ placeKind: 'center', id: EDIT_ID }} ctx={context()} />,
    );
    await waitFor(() => expect(screen.getByLabelText('Hide the centre…')).toBeTruthy());
  });
});
