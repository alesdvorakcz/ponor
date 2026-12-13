import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AdminCallError, searchPlaces, type PlaceHit } from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { aPlaceHit, OTHER_ID, PUBLIC_ID, REVIEW_ID, SITE_ID } from './adminFixtures';
import { PLACES_LIMIT, PlacesListView } from './PlacesList';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({ ...jest.requireActual('../../cloud/admin'), searchPlaces: jest.fn() }));

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

function context(over: Partial<AdminSlotContext> = {}): AdminSlotContext {
  return { view: 'places', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn(), ...over };
}

async function open(ctx = context()) {
  await render(<PlacesListView ctx={ctx} />);
  return ctx;
}

const type = async (text: string) => await fireEvent.changeText(screen.getByLabelText('Search places'), text);

describe('PlacesListView', () => {
  it('asks the server for the newest places on mount, with nothing typed, and shows the rows without a hint', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit()]);
    await open();
    await waitFor(() => expect(searchPlaces).toHaveBeenCalledWith({}, { query: null, kind: 'site', statuses: null, limit: PLACES_LIMIT }));
    expect(await screen.findByLabelText('Site · public, Rt Example')).toBeTruthy();
    expect(screen.queryByText('Find a site or centre')).toBeNull();
  });

  it('turns the ring with the newest-places words while it waits', async () => {
    (searchPlaces as jest.Mock).mockReturnValue(new Promise<PlaceHit[]>(() => {}));
    await open();
    expect(screen.getByText('Loading the newest places…')).toBeTruthy();
    expect(screen.queryByText('Searching…')).toBeNull();
  });

  it('turns the ring with the searching words while a typed name waits', async () => {
    (searchPlaces as jest.Mock).mockResolvedValueOnce([aPlaceHit()]).mockReturnValue(new Promise<PlaceHit[]>(() => {}));
    await open();
    await screen.findByLabelText('Site · public, Rt Example');
    await type('rt');
    expect(await screen.findByText('Searching…')).toBeTruthy();
  });

  it('words the order under the chips: newest first with nothing typed, by name once a name is typed', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit()]);
    await open();
    expect(await screen.findByText('Newest first · the latest 100')).toBeTruthy();
    expect(screen.queryByText('By name')).toBeNull();
    await type('rt');
    expect(await screen.findByText('By name')).toBeTruthy();
    expect(screen.queryByText('Newest first · the latest 100')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Search places'), '   ');
    expect(await screen.findByText('Newest first · the latest 100')).toBeTruthy();
  });

  it('keeps the newest line whatever the chips say', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await open();
    await fireEvent.press(screen.getByLabelText('Centres'));
    await fireEvent.press(screen.getByLabelText('Merged'));
    expect(await screen.findByText('Newest first · the latest 100')).toBeTruthy();
    await waitFor(() =>
      expect(searchPlaces).toHaveBeenLastCalledWith({}, { query: null, kind: 'center', statuses: ['merged'], limit: PLACES_LIMIT }),
    );
  });

  it('says the day a place was added after its kind and status, and leaves it out when it is not known', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit(), aPlaceHit({ id: OTHER_ID, name: 'No Day', createdAt: null })]);
    await open();
    expect(await screen.findByText('Site · public · 2 Dec')).toBeTruthy();
    expect(screen.getByText('Site · public')).toBeTruthy();
  });

  it('a chip that matches nothing, nothing typed, says so instead of turning the ring', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await open();
    await fireEvent.press(screen.getByLabelText('Merged'));
    expect(await screen.findByText('No place matches.')).toBeTruthy();
    expect(screen.queryByText('Loading the newest places…')).toBeNull();
  });

  it('searches for sites in every status by default, with the typed words', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit()]);
    await open();
    await type('  rt ex ');
    await waitFor(() =>
      expect(searchPlaces).toHaveBeenCalledWith({}, { query: 'rt ex', kind: 'site', statuses: null, limit: PLACES_LIMIT }),
    );
    expect(await screen.findByLabelText('Site · public, Rt Example')).toBeTruthy();
    expect(screen.getByText('Croatia · 14 dives')).toBeTruthy();
  });

  it('maps the kind chip and the status chips to the call', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await open();
    await type('cape');
    await waitFor(() => expect(searchPlaces).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('Centres'));
    await waitFor(() =>
      expect(searchPlaces).toHaveBeenLastCalledWith({}, { query: 'cape', kind: 'center', statuses: null, limit: PLACES_LIMIT }),
    );
    await fireEvent.press(screen.getByLabelText('Hidden'));
    await fireEvent.press(screen.getByLabelText('In review'));
    await waitFor(() =>
      expect(searchPlaces).toHaveBeenLastCalledWith({}, { query: 'cape', kind: 'center', statuses: ['pending', 'hidden'], limit: PLACES_LIMIT }),
    );
    await fireEvent.press(screen.getByLabelText('Hidden'));
    await fireEvent.press(screen.getByLabelText('In review'));
    await waitFor(() =>
      expect(searchPlaces).toHaveBeenLastCalledWith({}, { query: 'cape', kind: 'center', statuses: null, limit: PLACES_LIMIT }),
    );
  });

  it('words each row by its status and opens a place’s page', async () => {
    const hits: PlaceHit[] = [
      aPlaceHit(),
      aPlaceHit({ id: REVIEW_ID, name: 'Other Cape', status: 'pending', creatorEmail: 'ana@example.com' }),
      aPlaceHit({ id: OTHER_ID, name: 'Rt Old', status: 'merged', mergedIntoName: 'Rt Example' }),
      aPlaceHit({ id: PUBLIC_ID, name: null, status: 'hidden', dives: 6 }),
    ];
    (searchPlaces as jest.Mock).mockResolvedValue(hits);
    const ctx = await open(context({ item: { kind: 'place-page', placeKind: 'site', id: OTHER_ID } }));
    await type('rt');
    expect(await screen.findByLabelText('Site · in review, Other Cape')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
    expect(screen.getByText('into Rt Example')).toBeTruthy();
    expect(screen.getByLabelText('Site · hidden, Unnamed site')).toBeTruthy();
    expect(screen.getByLabelText('Site · merged, Rt Old').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByLabelText('Site · in review, Other Cape'));
    expect(ctx.open).toHaveBeenCalledWith({ kind: 'place-page', placeKind: 'site', id: REVIEW_ID });
  });

  it('opens a centre as a centre', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit({ kind: 'center', id: SITE_ID, name: 'Example Diving' })]);
    const ctx = await open();
    await type('ex');
    await fireEvent.press(await screen.findByLabelText('Centre · public, Example Diving'));
    expect(ctx.open).toHaveBeenCalledWith({ kind: 'place-page', placeKind: 'center', id: SITE_ID });
  });

  it('says so when nothing matches', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await open();
    await type('zzz');
    expect(await screen.findByText('No place matches.')).toBeTruthy();
  });

  it('ends 100 newest places with the newest-100 line', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue(Array.from({ length: PLACES_LIMIT }, (_, i) => aPlaceHit({ id: `id-${i}`, name: `Place ${i}` })));
    await open();
    expect(await screen.findByText('These are the newest 100. Type a name to find an older one.')).toBeTruthy();
    expect(screen.queryByText(/Only the first/u)).toBeNull();
  });

  it('says that only the first 100 are shown when 100 come back for a name', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue(Array.from({ length: PLACES_LIMIT }, (_, i) => aPlaceHit({ id: `id-${i}`, name: `Place ${i}` })));
    await open();
    await type('p');
    expect(await screen.findByText('Only the first 100 are shown. Narrow the search to see the rest.')).toBeTruthy();
    expect(screen.queryByText(/newest 100/u)).toBeNull();
  });

  it('does not say it for a shorter answer', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit()]);
    await open();
    await type('p');
    await screen.findByLabelText('Site · public, Rt Example');
    expect(screen.queryByText(/Only the first/u)).toBeNull();
    expect(screen.queryByText(/newest 100/u)).toBeNull();
  });

  it('asks again after a pane acted (ctx.version)', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit()]);
    const view = await render(<PlacesListView ctx={context()} />);
    await type('rt');
    await screen.findByLabelText('Site · public, Rt Example');
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit({ status: 'hidden' })]);
    await view.rerender(<PlacesListView ctx={context({ version: 1 })} />);
    expect(await screen.findByLabelText('Site · hidden, Rt Example')).toBeTruthy();
  });

  it('keeps the hits on screen while it asks again after an act', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([aPlaceHit()]);
    const view = await render(<PlacesListView ctx={context()} />);
    await type('rt');
    await screen.findByLabelText('Site · public, Rt Example');
    let release: (hits: PlaceHit[]) => void = () => {};
    (searchPlaces as jest.Mock).mockReturnValue(new Promise<PlaceHit[]>((resolve) => (release = resolve)));
    await view.rerender(<PlacesListView ctx={context({ version: 1 })} />);
    await waitFor(() => expect(searchPlaces).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Searching…')).toBeNull();
    expect(screen.queryByText('Loading the newest places…')).toBeNull();
    expect(screen.getByLabelText('Site · public, Rt Example')).toBeTruthy();
    await act(async () => release([aPlaceHit({ status: 'hidden' })]));
    expect(await screen.findByLabelText('Site · hidden, Rt Example')).toBeTruthy();
  });

  it('shows a refusal with a retry', async () => {
    (searchPlaces as jest.Mock).mockRejectedValueOnce(new AdminCallError('admin_search_places', { message: 'x' }));
    await open();
    expect(await screen.findByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy();
    expect(screen.queryByText('Loading the newest places…')).toBeNull();
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await open();
    expect(await screen.findByText('Nejnovější nahoře · posledních 100')).toBeTruthy();
    expect(screen.getByLabelText('Lokality')).toBeTruthy();
    expect(screen.getByLabelText('Sloučená')).toBeTruthy();
    expect(await screen.findByText('Žádné místo neodpovídá.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Hledat místa'), 'rt');
    expect(await screen.findByText('Podle názvu')).toBeTruthy();
  });

  it('says the loading and capped words in Czech', async () => {
    setActiveLanguage('cs');
    (searchPlaces as jest.Mock).mockReturnValueOnce(new Promise<PlaceHit[]>(() => {}));
    await open();
    expect(screen.getByText('Načítám nejnovější místa…')).toBeTruthy();
    await cleanup();
    (searchPlaces as jest.Mock).mockResolvedValue(Array.from({ length: PLACES_LIMIT }, (_, i) => aPlaceHit({ id: `id-${i}`, name: `Place ${i}` })));
    await open();
    expect(await screen.findByText('Tohle je nejnovějších 100. Starší místo najdete podle názvu.')).toBeTruthy();
  });
});
