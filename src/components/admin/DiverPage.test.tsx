import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import {
  AdminCallError,
  fetchDiver,
  fetchDivers,
  keepName,
  newUsername,
  reinstateDiver,
  removeName,
  setDiverNote,
  setTrust,
  suspendDiver,
} from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { shortDate } from '../../format/adminFormat';
import { aDiver, aDiverPage, aDiverPlace, aDiverReview, aDiverSuggestion, DIVER_ID, EDIT_ID, OTHER_ID, PUBLIC_ID } from './adminFixtures';
import { DiverPage } from './DiverPage';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchDiver: jest.fn(),
  fetchDivers: jest.fn(),
  setTrust: jest.fn(),
  setDiverNote: jest.fn(),
  suspendDiver: jest.fn(),
  reinstateDiver: jest.fn(),
  keepName: jest.fn(),
  removeName: jest.fn(),
  newUsername: jest.fn(),
}));

const SUSPENDED_AT = '2026-12-11T12:00:00Z';
const refused = (code: string) => new AdminCallError('admin_x', { code });

beforeEach(() => {
  (fetchDiver as jest.Mock).mockResolvedValue(aDiver());
  (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ items: [], threshold: 3 }));
  (setTrust as jest.Mock).mockResolvedValue(undefined);
  (setDiverNote as jest.Mock).mockResolvedValue(undefined);
  (suspendDiver as jest.Mock).mockResolvedValue({ places: 1, suggestions: 1, reports: 0 });
  (reinstateDiver as jest.Mock).mockResolvedValue(undefined);
  (keepName as jest.Mock).mockResolvedValue(undefined);
  (removeName as jest.Mock).mockResolvedValue(undefined);
  (newUsername as jest.Mock).mockResolvedValue('diver20577');
});

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

function context(): AdminSlotContext {
  return { view: 'divers', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn() };
}

async function open(ctx = context()) {
  await render(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={ctx} />);
  await waitFor(() => expect(screen.getByText('ana.marin@example.com')).toBeTruthy());
  return ctx;
}

/** The texts of the row a label heads: its label first, then its value. */
const valueOf = (label: string): string[] =>
  within(screen.getByText(label).parent as never)
    .getAllByText(/./u)
    .map((node) => String(node.props.children));

const DAY = '2026-12-02T10:00:00.000Z';
const manyPlaces = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    aDiverPlace({ id: `0192f3c0-0000-7000-8000-${String(i).padStart(12, '0')}`, name: `Reef ${i + 1}`, createdAt: DAY }),
  );

describe('DiverPage', () => {
  it('asks for the diver and the threshold, and shows who it is', async () => {
    await open();
    expect(fetchDiver).toHaveBeenCalledWith({}, DIVER_ID);
    expect(fetchDivers).toHaveBeenCalledWith({}, expect.objectContaining({ filter: 'all', query: null, limit: 1 }));
    expect(screen.getByText('Diver')).toBeTruthy();
    expect(screen.getByText('Account since 14 Oct 2026')).toBeTruthy();
  });

  it('shows the record rows from what the server counts', async () => {
    await open();
    expect(screen.getByText('Contributions')).toBeTruthy();
    expect(valueOf('Places approved')).toContain('2');
    expect(valueOf('In review')).toContain('1');
    expect(valueOf('Not added')).toContain('0');
    expect(valueOf('Suggestions')).toContain('4 · applied 3 · open 1');
    expect(valueOf('Reports sent')).toContain('1');
  });

  it('says how many places are public when that differs from the approved ones', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ approved: 2, published: 5, suggestions: 0, suggestionsApplied: 0, suggestionsOpen: 0 }));
    await open();
    expect(valueOf('Places approved')).toContain('2 · 5 public');
    expect(valueOf('Suggestions')).toContain('0');
  });

  describe('trust', () => {
    it('selects By count with its numbers when the diver has no word over the count', async () => {
      await open();
      expect(screen.getByLabelText('By count · 2 of 3').props.accessibilityState).toMatchObject({ selected: true });
      expect(screen.getByLabelText('Always').props.accessibilityState).toMatchObject({ selected: false });
      expect(screen.getByText(/^By count: trusted once their places approved in review reach 3\./u)).toBeTruthy();
    });

    it('Always sends always, then asks again and tells the list', async () => {
      const ctx = await open();
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ trust: 'always', trusted: true }));
      await fireEvent.press(screen.getByLabelText('Always'));
      await waitFor(() => expect(setTrust).toHaveBeenCalledWith({}, DIVER_ID, 'always'));
      await waitFor(() => expect(screen.getByLabelText('Always').props.accessibilityState).toMatchObject({ selected: true }));
      expect(screen.getByLabelText('By count').props.accessibilityState).toMatchObject({ selected: false });
      expect(ctx.changed).toHaveBeenCalled();
    });

    it('Never sends never, and By count sends null', async () => {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ trust: 'never' }));
      await open();
      await fireEvent.press(screen.getByLabelText('By count'));
      await waitFor(() => expect(setTrust).toHaveBeenCalledWith({}, DIVER_ID, null));
    });

    it('does nothing when the selected chip is pressed', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('By count · 2 of 3'));
      expect(setTrust).not.toHaveBeenCalled();
    });

    it('says so when the server turns the change away', async () => {
      (setTrust as jest.Mock).mockRejectedValue(refused('22023'));
      await open();
      await fireEvent.press(screen.getByLabelText('Never'));
      expect(await screen.findByText('The server doesn’t take that.')).toBeTruthy();
    });
  });

  describe('the admin’s note', () => {
    const field = () => screen.getByLabelText('Your note · only you read it');

    it('shows the note and does not save an unchanged one on leaving', async () => {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ note: 'Runs trips from Split.' }));
      await open();
      expect(field().props.value).toBe('Runs trips from Split.');
      await fireEvent(field(), 'blur');
      expect(setDiverNote).not.toHaveBeenCalled();
    });

    it('saves what was typed when the field is left, once', async () => {
      await open();
      await fireEvent.changeText(field(), 'Knows Vis well.');
      await fireEvent(field(), 'blur');
      await waitFor(() => expect(setDiverNote).toHaveBeenCalledWith({}, DIVER_ID, 'Knows Vis well.'));
      expect(await screen.findByText('Note saved.')).toBeTruthy();
      await fireEvent(field(), 'blur');
      expect(setDiverNote).toHaveBeenCalledTimes(1);
    });

    it('saves an emptied note as none', async () => {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ note: 'old' }));
      await open();
      await fireEvent.changeText(field(), '');
      await fireEvent(field(), 'blur');
      await waitFor(() => expect(setDiverNote).toHaveBeenCalledWith({}, DIVER_ID, null));
    });

    it('a click that follows typing is not swallowed: the save and the trust change both go', async () => {
      await open();
      await fireEvent.changeText(field(), 'Typed, then Never');
      const never = screen.getByLabelText('Never');
      // The browser blurs the field on mousedown, so the save starts before the click lands, with no render between.
      await act(async () => {
        field().props.onBlur();
        never.props.onClick({ nativeEvent: {}, target: never, currentTarget: never, stopPropagation: () => {} });
      });
      await waitFor(() => expect(setDiverNote).toHaveBeenCalledWith({}, DIVER_ID, 'Typed, then Never'));
      expect(setTrust).toHaveBeenCalledWith({}, DIVER_ID, 'never');
    });

    it('shows the note the server holds after a suspension wrote its own over it', async () => {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ note: 'old note' }));
      await open();
      expect(field().props.value).toBe('old note');
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await fireEvent.changeText(screen.getByLabelText('Your note · optional · only you read it'), 'Spam in the notes');
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ note: 'Spam in the notes', suspendedAt: SUSPENDED_AT }));
      await fireEvent.press(screen.getByLabelText('Suspend'));
      await waitFor(() => expect(field().props.value).toBe('Spam in the notes'));
    });

    it('says a failed save failed, keeps the text, and tries again on the next leave', async () => {
      (setDiverNote as jest.Mock).mockRejectedValueOnce(refused('22001'));
      await open();
      await fireEvent.changeText(field(), 'Keep me');
      await fireEvent(field(), 'blur');
      expect(await screen.findByText('The note was not saved, and your text is still here.')).toBeTruthy();
      expect(field().props.value).toBe('Keep me');
      await fireEvent(field(), 'blur');
      await waitFor(() => expect(setDiverNote).toHaveBeenCalledTimes(2));
      expect(await screen.findByText('Note saved.')).toBeTruthy();
    });
  });

  describe('suspending', () => {
    it('offers Suspend… and a dialog that says what it will do with this diver’s own counts', async () => {
      await open();
      expect(screen.queryByLabelText('Reinstate')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      expect(screen.getByText('Suspend ana.marin@example.com?')).toBeTruthy();
      expect(
        screen.getByText(
          'They keep their logbook, their own places and their versions, and publish nothing more. Their 1 place in review becomes Not added. Their 1 open suggestion is rejected. Their reports close. Their public places stay.',
        ),
      ).toBeTruthy();
      expect(suspendDiver).not.toHaveBeenCalled();
    });

    it('leaves out the sentences for what is not there', async () => {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ inReview: 0, suggestionsOpen: 0 }));
      await open();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      expect(screen.queryByText(/in review becomes/u)).toBeNull();
      expect(screen.queryByText(/open suggestion/u)).toBeNull();
      expect(screen.getByText(/Their reports close\./u)).toBeTruthy();
    });

    it('Cancel leaves everything as it was', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.queryByText('Suspend ana.marin@example.com?')).toBeNull();
      expect(suspendDiver).not.toHaveBeenCalled();
    });

    it('sends the optional note, then shows what the server did and offers Reinstate', async () => {
      const ctx = await open();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await fireEvent.changeText(screen.getByLabelText('Your note · optional · only you read it'), 'Spam in the notes');
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ suspendedAt: SUSPENDED_AT, inReview: 0, notAdded: 1, suggestionsOpen: 0 }));
      await fireEvent.press(screen.getByLabelText('Suspend'));
      await waitFor(() => expect(suspendDiver).toHaveBeenCalledWith({}, DIVER_ID, 'Spam in the notes'));
      expect(
        await screen.findByText(
          'Suspended on 11 Dec: 1 place became Not added, 1 suggestion was rejected, 0 reports were closed. Ponor tells them so, with support@ponor.app.',
        ),
      ).toBeTruthy();
      expect(screen.getByText('Diver · suspended')).toBeTruthy();
      expect(screen.getByLabelText('Reinstate')).toBeTruthy();
      expect(screen.queryByLabelText('Suspend…')).toBeNull();
      expect(screen.queryByText('Suspend ana.marin@example.com?')).toBeNull();
      expect(ctx.changed).toHaveBeenCalled();
    });

    it('keeps the dialog and the note when the server cannot be reached (#43)', async () => {
      (suspendDiver as jest.Mock).mockRejectedValueOnce(new Error('offline'));
      await open();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await fireEvent.changeText(screen.getByLabelText('Your note · optional · only you read it'), 'Third time.');
      await fireEvent.press(screen.getByLabelText('Suspend'));
      await waitFor(() => expect(screen.getByText(/Couldn’t reach|could not be reached/iu)).toBeTruthy());
      expect(screen.getByDisplayValue('Third time.')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Cancel'));
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      expect(screen.queryByText(/Couldn’t reach|could not be reached/iu)).toBeNull();
    });

    it('sends no note when none was typed', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await fireEvent.press(screen.getByLabelText('Suspend'));
      await waitFor(() => expect(suspendDiver).toHaveBeenCalledWith({}, DIVER_ID, null));
    });

    it('a double press on Suspend makes one call', async () => {
      await open();
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await doubleTap(screen.getByLabelText('Suspend'));
      await waitFor(() => expect(suspendDiver).toHaveBeenCalledTimes(1));
    });

    it('says the diver was suspended meanwhile when the server says it already is', async () => {
      (suspendDiver as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ suspendedAt: SUSPENDED_AT }));
      await fireEvent.press(screen.getByLabelText('Suspend…'));
      await fireEvent.press(screen.getByLabelText('Suspend'));
      expect(await screen.findByText('They were suspended meanwhile, so nothing was done.')).toBeTruthy();
      expect(await screen.findByLabelText('Reinstate')).toBeTruthy();
      expect(screen.queryByText('Suspend ana.marin@example.com?')).toBeNull();
    });
  });

  describe('a suspended diver', () => {
    beforeEach(() => {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ suspendedAt: SUSPENDED_AT, inReview: 0, notAdded: 1, note: 'Spam' }));
    });

    it('shows its line, the mark and Reinstate with what it does', async () => {
      await open();
      expect(screen.getByText('Suspended on 11 Dec. Ponor tells them so, with support@ponor.app.')).toBeTruthy();
      expect(screen.getByText('Diver · suspended')).toBeTruthy();
      expect(screen.getByText('Suspended')).toBeTruthy();
      expect(screen.getByText('Reinstating brings nothing back: a Not added place can be shared again and goes to review.')).toBeTruthy();
      expect(screen.queryByLabelText('Suspend…')).toBeNull();
    });

    it('Reinstate reinstates, then offers Suspend… again and tells the list', async () => {
      const ctx = await open();
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ notAdded: 1 }));
      await fireEvent.press(screen.getByLabelText('Reinstate'));
      await waitFor(() => expect(reinstateDiver).toHaveBeenCalledWith({}, DIVER_ID));
      expect(await screen.findByLabelText('Suspend…')).toBeTruthy();
      expect(screen.getByText('Reinstated.')).toBeTruthy();
      expect(ctx.changed).toHaveBeenCalled();
    });

    it('a double press on Reinstate makes one call', async () => {
      await open();
      await doubleTap(screen.getByLabelText('Reinstate'));
      await waitFor(() => expect(reinstateDiver).toHaveBeenCalledTimes(1));
    });

    it('says they are not suspended any more when someone reinstated them first', async () => {
      (reinstateDiver as jest.Mock).mockRejectedValue(refused('55000'));
      await open();
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver());
      await fireEvent.press(screen.getByLabelText('Reinstate'));
      expect(await screen.findByText('They are not suspended any more, so nothing was done.')).toBeTruthy();
      expect(await screen.findByLabelText('Suspend…')).toBeTruthy();
    });
  });

  it('shows no acts for an account that is gone', async () => {
    (fetchDiver as jest.Mock).mockRejectedValue(refused('P0002'));
    await render(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={context()} />);
    expect(await screen.findByText('It is no longer there.')).toBeTruthy();
    expect(screen.queryByLabelText('Suspend…')).toBeNull();
  });

  it('says an act’s account vanished meanwhile and shows no acts after', async () => {
    (setTrust as jest.Mock).mockRejectedValue(refused('P0002'));
    const ctx = await open();
    await fireEvent.press(screen.getByLabelText('Never'));
    expect(await screen.findByText('It is no longer there.')).toBeTruthy();
    expect(screen.queryByLabelText('Suspend…')).toBeNull();
    expect(ctx.changed).toHaveBeenCalled();
  });

  it('words the dialog in Czech through every plural form of the counts', async () => {
    setActiveLanguage('cs');
    for (const [count, review, open] of [
      [1, '1 jejich místo v kontrole přejde', '1 jejich otevřený návrh se zamítne'],
      [3, '3 jejich místa v kontrole přejdou', '3 jejich otevřené návrhy se zamítnou'],
      [5, '5 jejich míst v kontrole přejde', '5 jejich otevřených návrhů se zamítne'],
    ] as const) {
      (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ inReview: count, suggestionsOpen: count }));
      await render(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={context()} />);
      await fireEvent.press(await screen.findByLabelText('Pozastavit…'));
      expect(screen.getByText(new RegExp(`${review} do stavu Nepřidáno\\. ${open}\\.`, 'u'))).toBeTruthy();
      await cleanup();
    }
  });
});

describe('DiverPage · what the diver added', () => {
  it('draws no list, and no cluster label, for a diver who added nothing', async () => {
    await open();
    expect(screen.queryByText('Places they added')).toBeNull();
    expect(screen.queryByText('Suggestions they sent')).toBeNull();
  });

  it('lists the places with their kicker, name and sub, and the total beside the label', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(
      aDiver({
        places: [
          aDiverPlace({ name: 'Stončica', country: 'HR', dives: 14 }),
          aDiverPlace({ id: OTHER_ID, kind: 'center', name: null, status: 'pending', country: null, dives: 1 }),
          aDiverPlace({ id: '0192f3c0-0000-7000-8000-0000000000a1', name: 'Old reef', status: 'merged', mergedIntoName: 'Stončica' }),
          aDiverPlace({ id: '0192f3c0-0000-7000-8000-0000000000a2', name: 'Turned down', status: 'notAdded', country: 'ZZ', dives: 0 }),
        ],
        placesTotal: 4,
      }),
    );
    await open();
    const day = shortDate(DAY);
    expect(screen.getByText('Places they added')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText(`Site · public · ${day}`)).toBeTruthy();
    expect(screen.getByText('Croatia · 14 dives')).toBeTruthy();
    expect(screen.getByText(`Centre · in review · ${day}`)).toBeTruthy();
    expect(screen.getByText('Unnamed centre')).toBeTruthy();
    expect(screen.getByText('1 dive')).toBeTruthy();
    expect(screen.getByText(`Site · merged · ${day}`)).toBeTruthy();
    expect(screen.getByText('into Stončica')).toBeTruthy();
    expect(screen.getByText(`Site · not added · ${day}`)).toBeTruthy();
  });

  it('shows five places and Show all N, which shows the rest in place and goes', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ places: manyPlaces(8), placesTotal: 8 }));
    await open();
    expect(screen.getByText('Reef 5')).toBeTruthy();
    expect(screen.queryByText('Reef 6')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show all 8'));
    expect(screen.getByText('Reef 8')).toBeTruthy();
    expect(screen.queryByLabelText('Show all 8')).toBeNull();
  });

  it('has no Show all for five or fewer', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ places: manyPlaces(5), placesTotal: 5 }));
    await open();
    expect(screen.queryByLabelText(/^Show all/u)).toBeNull();
  });

  it('says it when the list is capped: Show the newest N of M, which shows those and goes', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ places: manyPlaces(200), placesTotal: 250 }));
    await open();
    expect(screen.queryByLabelText('Show all 250')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show the newest 200 of 250'));
    expect(screen.getByText('Reef 200')).toBeTruthy();
    expect(screen.queryByLabelText(/^Show/u)).toBeNull();
  });

  it('says the cap in Czech too', async () => {
    setActiveLanguage('cs');
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ places: manyPlaces(200), placesTotal: 250 }));
    await open();
    expect(screen.getByLabelText('Zobrazit nejnovějších 200 z 250')).toBeTruthy();
  });

  it('opens a place in Places with a history entry, and carries a mark', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ places: [aDiverPlace({ kind: 'center', id: PUBLIC_ID, name: 'Blue Dive' })], placesTotal: 1 }));
    const ctx = await open();
    await fireEvent.press(screen.getByLabelText('Centre · public, Blue Dive'));
    expect(ctx.goTo).toHaveBeenCalledWith('places', { kind: 'place-page', placeKind: 'center', id: PUBLIC_ID });
    expect(ctx.open).not.toHaveBeenCalled();
  });

  it('does not open a place the admin turned down, and it carries no mark', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ places: [aDiverPlace({ name: 'Turned down', status: 'notAdded' })], placesTotal: 1 }));
    const ctx = await open();
    expect(screen.getByText('Turned down')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Turned down/u })).toBeNull();
    expect(screen.queryByTestId('row-mark-page')).toBeNull();
    expect(ctx.goTo).not.toHaveBeenCalled();
  });

  it('lists the suggestions with the state, the place and the fields by label', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(
      aDiver({
        edits: [
          aDiverSuggestion({ fields: ['max_depth_m', 'description', 'mystery_key'] }),
          aDiverSuggestion({ id: OTHER_ID, placeKind: 'center', placeName: null, placeStatus: 'active', status: 'applied', fields: ['phone'] }),
          aDiverSuggestion({ id: PUBLIC_ID, status: 'rejected', fields: ['latitude', 'longitude'] }),
        ],
        editsTotal: 3,
      }),
    );
    await open();
    const day = shortDate('2026-12-06T10:00:00.000Z');
    expect(screen.getByText('Suggestions they sent')).toBeTruthy();
    expect(screen.getByText(`Suggestion · site · waiting · ${day}`)).toBeTruthy();
    expect(screen.getByText('Site depth · Description · mystery_key')).toBeTruthy();
    expect(screen.getByText(`Suggestion · centre · applied · ${day}`)).toBeTruthy();
    expect(screen.getByText('Unnamed centre')).toBeTruthy();
    expect(screen.getByText(`Suggestion · site · rejected · ${day}`)).toBeTruthy();
    expect(screen.getByText('Position')).toBeTruthy();
  });

  it('shows five suggestions and Show all N', async () => {
    const edits = Array.from({ length: 7 }, (_, i) => aDiverSuggestion({ id: `0192f3c0-0000-7000-8000-${String(i).padStart(12, '0')}`, placeName: `Wall ${i + 1}` }));
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ edits, editsTotal: 7 }));
    await open();
    expect(screen.queryByText('Wall 6')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show all 7'));
    expect(screen.getByText('Wall 7')).toBeTruthy();
  });

  it('opens a waiting suggestion in Waiting, and a decided one as its place in Places', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(
      aDiver({
        edits: [
          aDiverSuggestion({ id: OTHER_ID, placeName: 'Open one', status: 'open' }),
          aDiverSuggestion({ id: DIVER_ID, placeKind: 'center', placeId: PUBLIC_ID, placeName: 'Done one', status: 'applied' }),
        ],
        editsTotal: 2,
      }),
    );
    const ctx = await open();
    await fireEvent.press(screen.getByLabelText(/Open one/u));
    expect(ctx.goTo).toHaveBeenLastCalledWith('waiting', { kind: 'suggestion', placeKind: 'site', id: OTHER_ID });
    await fireEvent.press(screen.getByLabelText(/Done one/u));
    expect(ctx.goTo).toHaveBeenLastCalledWith('places', { kind: 'place-page', placeKind: 'center', id: PUBLIC_ID });
  });

  it('lists the reviews they wrote (#43) with where each stands, and opens one under Divers', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(
      aDiver({
        reviews: [
          aDiverReview({ state: 'hidden' }),
          aDiverReview({ id: OTHER_ID, placeKind: 'center', placeName: null, words: null, rating: 2, state: 'held', day: null }),
          aDiverReview({ id: PUBLIC_ID, placeName: 'Third' }),
        ],
        reviewsTotal: 3,
      }),
    );
    const ctx = await open();
    expect(screen.getByText('Reviews they wrote')).toBeTruthy();
    expect(screen.getByText('Review · site · hidden · 20 May 2026')).toBeTruthy();
    expect(screen.getAllByText('4 / 5 · A fine wall.')).toHaveLength(2);
    expect(screen.getByText('Review · centre · waiting')).toBeTruthy();
    expect(screen.getByText('2 / 5')).toBeTruthy();
    expect(screen.getByText('Review · site · 20 May 2026')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/Stončica/u));
    expect(ctx.goTo).toHaveBeenLastCalledWith('divers', { kind: 'review', placeKind: 'site', id: EDIT_ID });
  });

  it('tells of the reviews before a suspension only when there are some', async () => {
    const sentence = /Nobody reads their reviews until you reinstate them\./u;
    await open();
    await fireEvent.press(screen.getByLabelText('Suspend…'));
    expect(screen.queryByText(sentence)).toBeNull();
    await cleanup();
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ reviews: [aDiverReview()], reviewsTotal: 1 }));
    await open();
    await fireEvent.press(screen.getByLabelText('Suspend…'));
    expect(screen.getByText(sentence)).toBeTruthy();
  });

  it('does not open a suggestion whose place is gone, and it carries no mark', async () => {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ edits: [aDiverSuggestion({ placeName: null, placeStatus: null, status: 'applied' })], editsTotal: 1 }));
    const ctx = await open();
    expect(screen.getByText('Unnamed site')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Unnamed site/u })).toBeNull();
    expect(screen.queryByTestId('row-mark-page')).toBeNull();
    expect(ctx.goTo).not.toHaveBeenCalled();
  });

  it('says it all in Czech', async () => {
    setActiveLanguage('cs');
    (fetchDiver as jest.Mock).mockResolvedValue(
      aDiver({
        places: [...manyPlaces(6), aDiverPlace({ id: OTHER_ID, kind: 'center', name: 'Modrá', status: 'notAdded', country: null, dives: 2 })],
        placesTotal: 7,
        edits: [aDiverSuggestion({ placeKind: 'center', fields: ['phone'], status: 'open' })],
        editsTotal: 1,
      }),
    );
    await render(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={context()} />);
    await waitFor(() => expect(screen.getByText('Přidaná místa')).toBeTruthy());
    expect(screen.getByText('Odeslané návrhy oprav')).toBeTruthy();
    expect(screen.getByLabelText('Zobrazit všech 7')).toBeTruthy();
    expect(screen.getByText(`Návrh · centrum · čeká · ${shortDate('2026-12-06T10:00:00.000Z')}`)).toBeTruthy();
    expect(screen.getByText('Telefon')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Zobrazit všech 7'));
    expect(screen.getByText(`Centrum · nepřidané · ${shortDate(DAY)}`)).toBeTruthy();
  });
});

describe('DiverPage · when Back returns to it', () => {
  it('reads the diver again, once, when the area says the screen came back', async () => {
    const ctx = context();
    const view = await render(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={ctx} />);
    await waitFor(() => expect(screen.getByText('ana.marin@example.com')).toBeTruthy());
    expect(fetchDiver).toHaveBeenCalledTimes(1);
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ suggestionsOpen: 0, suggestionsApplied: 4 }));
    await view.rerender(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={{ ...ctx, returned: 1 }} />);
    await waitFor(() => expect(fetchDiver).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(valueOf('Suggestions')).toContain('4 · applied 4'));
  });
});

/** #147: who the diver is to others, and a word from the list in either. */
describe('the name and the username', () => {
  async function openNamed(over: Parameters<typeof aDiver>[0]) {
    (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ username: 'ana.marin', name: 'Ana Marín', ...over }));
    const ctx = context();
    await render(<DiverPage item={{ kind: 'diver', id: DIVER_ID }} ctx={ctx} />);
    await waitFor(() => expect(screen.getByText('ana.marin@example.com')).toBeTruthy());
    return ctx;
  }

  it('heads the page with the name, the username and the address under it', async () => {
    await openNamed({});
    expect(screen.getByText('Ana Marín')).toBeTruthy();
    expect(screen.getByText('@ana.marin')).toBeTruthy();
    expect(screen.queryByText(/a word from your list/u)).toBeNull();
    expect(screen.getByLabelText('Remove name…')).toBeTruthy();
    expect(screen.getByLabelText('New username…')).toBeTruthy();
    expect(screen.queryByLabelText('Keep name')).toBeNull();
  });

  it('heads a diver with no name with the username, and offers no Remove name…', async () => {
    await openNamed({ name: null });
    expect(screen.getByText('@ana.marin')).toBeTruthy();
    expect(screen.queryByLabelText('Remove name…')).toBeNull();
  });

  it('says a listed name waits, keeps the words it shows, and tells the list', async () => {
    const ctx = await openNamed({ nameFlaggedAt: '2026-12-19T09:00:00Z' });
    expect(screen.getByText(/Their name holds a word from your list/u)).toBeTruthy();
    expect(screen.getByText('Listed word')).toBeTruthy();
    // While a name waits the bar is about the name: *New username…* is back once it is settled (the owner's pick B).
    expect(screen.getByLabelText('Remove name…')).toBeTruthy();
    expect(screen.queryByLabelText('New username…')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Keep name'));
    await waitFor(() => expect(keepName).toHaveBeenCalledWith(expect.anything(), DIVER_ID, 'name', 'Ana Marín'));
    await waitFor(() => expect(ctx.changed).toHaveBeenCalled());
  });

  it('keeps a listed username', async () => {
    await openNamed({ usernameFlaggedAt: '2026-12-19T09:00:00Z' });
    expect(screen.getByText(/Their username holds a word from your list/u)).toBeTruthy();
    expect(screen.queryByLabelText('Keep name')).toBeNull();
    expect(screen.queryByLabelText('Remove name…')).toBeNull();
    expect(screen.getByLabelText('New username…')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Keep username'));
    await waitFor(() => expect(keepName).toHaveBeenCalledWith(expect.anything(), DIVER_ID, 'username', 'ana.marin'));
  });

  it('offers to keep or replace each when both wait', async () => {
    await openNamed({ nameFlaggedAt: '2026-12-19T09:00:00Z', usernameFlaggedAt: '2026-12-19T09:00:00Z' });
    expect(screen.getByText(/Their name holds/u)).toBeTruthy();
    expect(screen.getByText(/Their username holds/u)).toBeTruthy();
    for (const label of ['Keep name', 'Keep username', 'Remove name…', 'New username…']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it('says so, and looks again, when the words changed since the page was read', async () => {
    (keepName as jest.Mock).mockRejectedValueOnce(refused('55000'));
    await openNamed({ nameFlaggedAt: '2026-12-19T09:00:00Z' });
    await fireEvent.press(screen.getByLabelText('Keep name'));
    await waitFor(() => expect(fetchDiver).toHaveBeenCalledTimes(2));
  });

  it('removes a name after asking', async () => {
    await openNamed({});
    await fireEvent.press(screen.getByLabelText('Remove name…'));
    expect(screen.getByText('Remove the name Ana Marín?')).toBeTruthy();
    expect(screen.getByText('Their account has no name then, and they can choose another. Ponor doesn’t tell them why.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remove'));
    await waitFor(() => expect(removeName).toHaveBeenCalledWith(expect.anything(), DIVER_ID, 'Ana Marín'));
  });

  /** Found in the PR's second review: the question named one name and the act took whatever was there. */
  it('looks again when the name in the question is no longer the diver’s', async () => {
    (removeName as jest.Mock).mockRejectedValueOnce(refused('55000'));
    await openNamed({});
    await fireEvent.press(screen.getByLabelText('Remove name…'));
    await fireEvent.press(screen.getByLabelText('Remove'));
    await waitFor(() => expect(fetchDiver).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('The name is removed.')).toBeNull();
  });

  it('gives a new username after asking, and says which', async () => {
    await openNamed({});
    await fireEvent.press(screen.getByLabelText('New username…'));
    expect(screen.getByText('Give @ana.marin a new username?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Give a new one'));
    await waitFor(() => expect(newUsername).toHaveBeenCalledWith(expect.anything(), DIVER_ID, 'ana.marin'));
    await waitFor(() => expect(screen.getByText('Their username is now @diver20577.')).toBeTruthy());
  });
});
