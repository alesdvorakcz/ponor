import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import { AdminCallError, closeResearchNote, editPlace, fetchPlace, hidePlace, type AdminPlace } from '../../cloud/admin';
import type { MapRegion } from '../../domain/mapSites';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { DiveMap } from '../DiveMap';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { aPlace, IDENTITY_NOTE_ID, NOTE_ID, OTHER_NOTE_ID, SITE_ID } from './adminFixtures';
import { ResearchNoteReview } from './ResearchNote';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchPlace: jest.fn(),
  closeResearchNote: jest.fn(),
  editPlace: jest.fn(),
  hidePlace: jest.fn(),
}));

const POSITION_NOTE = {
  id: NOTE_ID,
  kind: 'position',
  note: 'The pin sits on the harbour wall. A club page puts the wreck 400 m north-east.',
  researchedAt: '2026-12-05T09:00:00Z',
};
const CONFLICT_NOTE = { id: OTHER_NOTE_ID, kind: 'conflict', note: 'Two sources disagree on the depth.', researchedAt: '2026-12-05T09:00:00Z' };
const IDENTITY_NOTE = { id: IDENTITY_NOTE_ID, kind: 'identity', note: 'A wreck off the harbour wall, listed by two clubs.', researchedAt: '2026-12-05T09:00:00Z' };
const FACTS = [
  { field: 'max_depth_m', value: 38, source: 'https://www.example.com/wreck', sourceName: null, evidenceCheck: 'found', scope: 'site', published: true },
  { field: 'name', value: 'Margarita', source: null, sourceName: 'A dive guide', evidenceCheck: 'not_found', scope: 'site', published: false },
  { field: 'entry', value: ['boat'], source: 'https://example.org/b', sourceName: null, evidenceCheck: 'unchecked', scope: 'site', published: false },
];

const site = (over: Partial<AdminPlace> = {}) =>
  aPlace({ status: 'active', approvedVia: 'import', notes: [POSITION_NOTE], facts: FACTS, ...over });

beforeEach(() => {
  (fetchPlace as jest.Mock).mockResolvedValue(site());
  (closeResearchNote as jest.Mock).mockResolvedValue(undefined);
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
  return { view: 'research', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn() };
}

function Pane({ ctx, id = NOTE_ID }: { ctx: AdminSlotContext; id?: string }) {
  const [store] = useState(createOverlayStore);
  return (
    <AdminOverlayContext.Provider value={store}>
      <ResearchNoteReview item={{ kind: 'note', id, siteId: SITE_ID }} ctx={ctx} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function open(ctx = context(), id = NOTE_ID) {
  await render(<Pane ctx={ctx} id={id} />);
  await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
  return ctx;
}

function mapProps() {
  const call = (DiveMap as unknown as jest.Mock).mock.calls.at(-1);
  if (call === undefined) throw new Error('the map was not drawn');
  return call[0] as { onRegionSettled: (region: MapRegion) => void };
}

const NO_ACTS = ['Move the pin', 'Edit', 'Hide…', 'Close the note', 'It is real · close the note'];
const expectNoActs = () => {
  for (const label of NO_ACTS) expect(screen.queryByLabelText(label)).toBeNull();
};

describe('ResearchNoteReview', () => {
  it('shows the note, the site it is about and its acts', async () => {
    await open();
    expect(fetchPlace).toHaveBeenCalledWith({}, 'site', SITE_ID);
    expect(screen.getByText('Research note · position')).toBeTruthy();
    expect(screen.getByText('Rt Example')).toBeTruthy();
    expect(screen.getByText('Site · public · from OpenStreetMap · researched 5 Dec')).toBeTruthy();
    expect(screen.getByText(/^The pin sits on the harbour wall/u)).toBeTruthy();
    for (const label of ['Move the pin', 'Edit', 'Hide…', 'Close the note']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByLabelText('It is real · close the note')).toBeNull();
  });

  it('lists what research found, each fact with the page’s domain and *quote found* only when found', async () => {
    await open();
    expect(screen.getByText('What research found')).toBeTruthy();
    expect(screen.getByText('example.com · quote found')).toBeTruthy();
    // a source with no address shows the name research gave it; an unchecked or missing quote says nothing
    expect(screen.getByText('A dive guide')).toBeTruthy();
    expect(screen.getByText('example.org')).toBeTruthy();
    expect(screen.queryByText(/https?:/u)).toBeNull();
    expect(screen.getAllByText('Site depth').length).toBeGreaterThan(0);
  });

  it('shows the site’s other open notes, each with its own Close, and the identity note as context only', async () => {
    (fetchPlace as jest.Mock).mockResolvedValue(site({ notes: [POSITION_NOTE, CONFLICT_NOTE, IDENTITY_NOTE] }));
    await open();
    expect(screen.getByText('Other open notes on this site')).toBeTruthy();
    expect(screen.getByText('Two sources disagree on the depth.')).toBeTruthy();
    expect(screen.getByLabelText('Close the conflict note')).toBeTruthy();
    expect(screen.getByText('What research says this is')).toBeTruthy();
    expect(screen.getByText('A wreck off the harbour wall, listed by two clubs.')).toBeTruthy();
    expect(screen.queryByLabelText('Close the identity note')).toBeNull();
  });

  it('closing another note closes only that one, and the pane keeps its own acts', async () => {
    (fetchPlace as jest.Mock).mockResolvedValue(site({ notes: [POSITION_NOTE, CONFLICT_NOTE] }));
    const ctx = await open();
    (fetchPlace as jest.Mock).mockResolvedValue(site({ notes: [POSITION_NOTE] }));
    await fireEvent.press(screen.getByLabelText('Close the conflict note'));
    await waitFor(() => expect(closeResearchNote).toHaveBeenCalledWith({}, OTHER_NOTE_ID));
    await waitFor(() => expect(screen.queryByText('Two sources disagree on the depth.')).toBeNull());
    expect(screen.getByLabelText('Close the note')).toBeTruthy();
    expect(ctx.changed).toHaveBeenCalledTimes(1);
  });

  describe('Move the pin', () => {
    it('places the pin and saves the position, closing this note in the same call', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Move the pin'));
      expect(screen.getByText('Drag the map until the pin sits on the site. Saving closes the note.')).toBeTruthy();
      await act(async () => mapProps().onRegionSettled({ latitude: 43.0668, longitude: 16.1912, latitudeDelta: 0.01, longitudeDelta: 0.01 }));
      await fireEvent.press(screen.getByLabelText('Use this position'));
      await waitFor(() =>
        expect(editPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, { latitude: 43.0668, longitude: 16.1912 }, NOTE_ID),
      );
      await waitFor(() => expect(screen.getByText(/^Moved\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('Cancel goes back to the note and saves nothing', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Move the pin'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Close the note')).toBeTruthy();
      expect(editPlace).not.toHaveBeenCalled();
    });

    it('is not offered for a place with no position, or for other kinds of note', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(site({ fields: { name: 'Rt Example' }, nearby: [] }));
      await open();
      expect(screen.queryByLabelText('Move the pin')).toBeNull();
      expect(screen.getByLabelText('Edit')).toBeTruthy();
    });
  });

  describe('Edit', () => {
    it('saves what changed and closes the note with it', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      expect(screen.getByText('Saving closes the note.')).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall.');
      await fireEvent.press(screen.getByLabelText('Save and close the note'));
      await waitFor(() => expect(editPlace).toHaveBeenCalledWith({}, 'site', SITE_ID, { description: 'A wall.' }, NOTE_ID));
      await waitFor(() => expect(screen.getByText(/^Saved\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('Cancel goes back', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByLabelText('Close the note')).toBeTruthy();
      expect(editPlace).not.toHaveBeenCalled();
    });

    it('keeps the editor and says why when the server does not take it', async () => {
      (editPlace as jest.Mock).mockRejectedValue(refused('22001'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall.');
      await fireEvent.press(screen.getByLabelText('Save and close the note'));
      await waitFor(() => expect(screen.getByText('The server doesn’t take that.')).toBeTruthy());
      expect(ctx.changed).not.toHaveBeenCalled();
    });
  });

  describe('Hide…', () => {
    it('asks first and hides on confirm, closing the note in the same call', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      expect(screen.getByText('Hide Rt Example?')).toBeTruthy();
      expect(screen.getByText(/1 dive logged there keeps its name/u)).toBeTruthy();
      expect(hidePlace).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByLabelText('Hide'));
      await waitFor(() => expect(hidePlace).toHaveBeenCalledWith({}, 'site', SITE_ID, NOTE_ID));
      await waitFor(() => expect(screen.getByText(/^Hidden\./u)).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('Cancel in the dialog hides nothing', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Hide…'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(hidePlace).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Close the note')).toBeTruthy();
    });
  });

  describe('Close the note', () => {
    it('answers the note with nothing changed, and the note leaves the list', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Close the note'));
      await waitFor(() => expect(closeResearchNote).toHaveBeenCalledWith({}, NOTE_ID));
      await waitFor(() => expect(screen.getByText('Closed. The note has left the list.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('runs once on a double press', async () => {
      await open();
      await doubleTap(screen.getByLabelText('Close the note'));
      await waitFor(() => expect(closeResearchNote).toHaveBeenCalledTimes(1));
    });
  });

  describe('an unconfirmed note', () => {
    beforeEach(() => {
      (fetchPlace as jest.Mock).mockResolvedValue(site({ notes: [IDENTITY_NOTE], facts: [] }));
    });

    it('reads It is real · close the note, Hide… and Edit', async () => {
      await open(context(), IDENTITY_NOTE_ID);
      expect(screen.getByText('Research note · unconfirmed')).toBeTruthy();
      expect(screen.getByText('A wreck off the harbour wall, listed by two clubs.')).toBeTruthy();
      expect(screen.getByLabelText('It is real · close the note')).toBeTruthy();
      expect(screen.getByLabelText('Hide…')).toBeTruthy();
      expect(screen.getByLabelText('Edit')).toBeTruthy();
      expect(screen.queryByLabelText('Close the note')).toBeNull();
      expect(screen.queryByLabelText('Move the pin')).toBeNull();
      expect(screen.queryByText('What research says this is')).toBeNull();
    });

    it('It is real closes the note and leaves the site as it is', async () => {
      const ctx = await open(context(), IDENTITY_NOTE_ID);
      await fireEvent.press(screen.getByLabelText('It is real · close the note'));
      await waitFor(() => expect(closeResearchNote).toHaveBeenCalledWith({}, IDENTITY_NOTE_ID));
      await waitFor(() => expect(screen.getByText('Closed. The site stays as it is.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });
  });

  describe('when the note changed elsewhere', () => {
    it('P0002 on an act says it is no longer there and shows no acts', async () => {
      (closeResearchNote as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Close the note'));
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('55000 with the note closed meanwhile says so, from the place as it is now', async () => {
      (closeResearchNote as jest.Mock).mockRejectedValue(refused('55000'));
      const ctx = await open();
      (fetchPlace as jest.Mock).mockResolvedValue(site({ notes: [] }));
      await fireEvent.press(screen.getByLabelText('Close the note'));
      await waitFor(() => expect(screen.getByText('Not closed: the note was closed meanwhile, so it has left the list.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('55000 with the site hidden meanwhile says so and shows no acts', async () => {
      (editPlace as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      await fireEvent.press(screen.getByLabelText('Edit'));
      await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall.');
      (fetchPlace as jest.Mock).mockResolvedValue(site({ status: 'hidden' }));
      await fireEvent.press(screen.getByLabelText('Save and close the note'));
      await waitFor(() => expect(screen.getByText('Not saved: the site was hidden meanwhile.')).toBeTruthy());
      expect(screen.queryByText(/changed meanwhile/u)).toBeNull();
      expectNoActs();
    });

    it('55000 with the note still open says it changed, and the acts stay', async () => {
      (closeResearchNote as jest.Mock).mockRejectedValue(refused('55000'));
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Close the note'));
      await waitFor(() => expect(screen.getByText(/^Not closed: it changed meanwhile/u)).toBeTruthy());
      expect(screen.getByLabelText('Close the note')).toBeTruthy();
      expect(ctx.changed).not.toHaveBeenCalled();
    });

    it('a note that is not among the site’s open notes is no longer there', async () => {
      (fetchPlace as jest.Mock).mockResolvedValue(site({ notes: [CONFLICT_NOTE] }));
      const ctx = context();
      await render(<Pane ctx={ctx} />);
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
      expectNoActs();
    });

    it('a site that is gone is no longer there', async () => {
      (fetchPlace as jest.Mock).mockRejectedValue(refused('P0002'));
      const ctx = context();
      await render(<Pane ctx={ctx} />);
      await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
      expect(ctx.changed).toHaveBeenCalledTimes(1);
    });

    it('an unreachable server offers Try again', async () => {
      (fetchPlace as jest.Mock).mockRejectedValueOnce(new TypeError('network')).mockResolvedValue(site());
      await render(<Pane ctx={context()} />);
      await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
      await fireEvent.press(screen.getByLabelText('Try again'));
      await waitFor(() => expect(screen.getByLabelText('Close the note')).toBeTruthy());
    });
  });

  it('renders odd data: no name, no facts, a fact of a field this build has no label for, a null source', async () => {
    (fetchPlace as jest.Mock).mockResolvedValue(
      site({
        fields: {},
        facts: [
          { field: 'odd_field', value: { a: 1 }, source: null, sourceName: null, evidenceCheck: null, scope: null, published: false },
          { field: 'history', value: null, source: 'not a url', sourceName: null, evidenceCheck: 'found', scope: null, published: true },
        ],
      }),
    );
    await open();
    expect(screen.getByText('Unnamed site')).toBeTruthy();
    expect(screen.getByText('odd_field')).toBeTruthy();
    expect(screen.getByText('{"a":1}')).toBeTruthy();
    expect(screen.getByText('no source')).toBeTruthy();
    expect(screen.getByText('not a url · quote found')).toBeTruthy();
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    await open();
    expect(screen.getByText('Poznámka výzkumu · poloha')).toBeTruthy();
    expect(screen.getByText('Lokalita · veřejná · z OpenStreetMap · prozkoumáno 5. 12.')).toBeTruthy();
    for (const label of ['Posunout špendlík', 'Upravit', 'Skrýt…', 'Uzavřít poznámku']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByText('example.com · citace nalezena')).toBeTruthy();
  });
});
