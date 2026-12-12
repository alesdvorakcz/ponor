import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AdminCallError, fetchResearchNotes, type ResearchNote } from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { aResearchNote, aResearchPage, NOTE_ID, OTHER_ID, SITE_ID } from './adminFixtures';
import { RESEARCH_PAGE, ResearchListView } from './ResearchList';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({ ...jest.requireActual('../../cloud/admin'), fetchResearchNotes: jest.fn() }));

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

function context(over: Partial<AdminSlotContext> = {}): AdminSlotContext {
  return { view: 'research', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn(), ...over };
}

const many = (count: number, from = 0): ResearchNote[] =>
  Array.from({ length: count }, (_, i) =>
    aResearchNote({ id: `note-${from + i}`, siteId: `site-${from + i}`, name: `Site ${from + i}`, note: `Note ${from + i}` }),
  );

async function open(ctx = context()) {
  const view = await render(<ResearchListView ctx={ctx} />);
  await waitFor(() => expect(screen.getByText('Names')).toBeTruthy());
  return { ctx, view };
}

describe('ResearchListView', () => {
  it('shows the four chips in order with their counts, and the open notes', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage({ total: 1122 }));
    await open();
    const chips = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(chips.slice(0, 4)).toEqual(['Names, 41', 'Positions, 26', 'Conflicts, 327', 'Unconfirmed, 728']);
    expect(screen.getByText('1122 open notes')).toBeTruthy();
    expect(fetchResearchNotes).toHaveBeenCalledWith({}, { kind: null, country: null, limit: RESEARCH_PAGE, offset: 0 });
  });

  it('draws a row as kind and country, the site’s name and the note’s start', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage());
    await open();
    expect(screen.getByText('Positions · Croatia')).toBeTruthy();
    expect(screen.getByText('Rt Example')).toBeTruthy();
    expect(screen.getByText(/^The pin sits on the harbour wall/u)).toBeTruthy();
  });

  it('opens a note by its site and its own id, and marks the open one', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage());
    const ctx = context({ item: { kind: 'note', id: NOTE_ID, siteId: SITE_ID } });
    await open(ctx);
    const row = screen.getByLabelText('Positions · Croatia, Rt Example');
    expect(row.props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(row);
    expect(ctx.open).toHaveBeenCalledWith({ kind: 'note', id: NOTE_ID, siteId: SITE_ID });
  });

  it('narrows to a kind, and back on a second press', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage());
    await open();
    await fireEvent.press(screen.getByLabelText('Conflicts, 327'));
    await waitFor(() =>
      expect(fetchResearchNotes).toHaveBeenLastCalledWith({}, { kind: 'conflict', country: null, limit: RESEARCH_PAGE, offset: 0 }),
    );
    expect(screen.getByLabelText('Conflicts, 327').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByLabelText('Conflicts, 327'));
    await waitFor(() =>
      expect(fetchResearchNotes).toHaveBeenLastCalledWith({}, { kind: null, country: null, limit: RESEARCH_PAGE, offset: 0 }),
    );
  });

  it('lists the countries research has notes in and narrows to the chosen one', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage());
    await open();
    expect(screen.queryByLabelText('Greece, 222')).toBeNull();
    await fireEvent.press(screen.getByLabelText('All countries'));
    expect(screen.getByLabelText('Croatia, 900')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Greece, 222'));
    await waitFor(() =>
      expect(fetchResearchNotes).toHaveBeenLastCalledWith({}, { kind: null, country: 'GR', limit: RESEARCH_PAGE, offset: 0 }),
    );
    expect(screen.queryByLabelText('Croatia, 900')).toBeNull();
    expect(screen.getByLabelText('Greece')).toBeTruthy();
  });

  it('pages with Show more: the offset grows by the limit and the list keeps its rows and the open note', async () => {
    const first = many(RESEARCH_PAGE);
    (fetchResearchNotes as jest.Mock)
      .mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 3, items: first }))
      .mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 3, items: many(3, RESEARCH_PAGE) }));
    const ctx = context({ item: { kind: 'note', id: 'note-0', siteId: 'site-0' } });
    await open(ctx);
    expect(screen.getByText('Site 0')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Show more'));
    await waitFor(() => expect(screen.getByText(`Site ${RESEARCH_PAGE + 2}`)).toBeTruthy());
    expect(fetchResearchNotes).toHaveBeenLastCalledWith({}, { kind: null, country: null, limit: RESEARCH_PAGE, offset: RESEARCH_PAGE });
    expect(screen.getByText('Site 0')).toBeTruthy();
    expect(screen.getByText(`Site ${RESEARCH_PAGE - 1}`)).toBeTruthy();
    expect(screen.getByLabelText('Positions · Croatia, Site 0').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByLabelText('Show more')).toBeNull();
  });

  it('shows the ring while a chip change reads, then the rows', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValueOnce(aResearchPage());
    await open();
    let answer: (page: ReturnType<typeof aResearchPage>) => void = () => {};
    (fetchResearchNotes as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByLabelText('Conflicts, 327'));
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    await act(async () => answer(aResearchPage({ items: many(1) })));
    expect(screen.getByText('Site 0')).toBeTruthy();
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('does not ring Show more for a background re-read', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 3, items: many(RESEARCH_PAGE) }));
    const { view, ctx } = await open();
    (fetchResearchNotes as jest.Mock).mockReturnValue(new Promise(() => {}));
    await view.rerender(<ResearchListView ctx={{ ...ctx, version: 1 }} />);
    expect(screen.getByLabelText('Show more').props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('shows the ring on Show more while its page is on its way', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 3, items: many(RESEARCH_PAGE) }));
    await open();
    let answer: (page: ReturnType<typeof aResearchPage>) => void = () => {};
    (fetchResearchNotes as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByLabelText('Show more'));
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    expect(screen.getByLabelText('Show more').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await act(async () => answer(aResearchPage({ total: RESEARCH_PAGE + 3, items: many(3, RESEARCH_PAGE) })));
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('offers no Show more when every note is shown', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage({ total: 1 }));
    await open();
    expect(screen.queryByLabelText('Show more')).toBeNull();
  });

  it('a double press on Show more asks once', async () => {
    (fetchResearchNotes as jest.Mock)
      .mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE * 2, items: many(RESEARCH_PAGE) }))
      .mockResolvedValue(aResearchPage({ total: RESEARCH_PAGE * 2, items: many(RESEARCH_PAGE, RESEARCH_PAGE) }));
    await open();
    const more = screen.getByLabelText('Show more');
    await fireEvent.press(more);
    await fireEvent.press(more);
    await waitFor(() => expect(screen.getByText(`Site ${RESEARCH_PAGE * 2 - 1}`)).toBeTruthy());
    expect(fetchResearchNotes).toHaveBeenCalledTimes(2);
  });

  it('after a pane acted, reloads the rows it had loaded and drops the closed note', async () => {
    (fetchResearchNotes as jest.Mock)
      .mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 2, items: many(RESEARCH_PAGE) }))
      .mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 2, items: many(2, RESEARCH_PAGE) }));
    const ctx = context();
    const { view } = await open(ctx);
    await fireEvent.press(screen.getByLabelText('Show more'));
    await waitFor(() => expect(screen.getByText(`Site ${RESEARCH_PAGE + 1}`)).toBeTruthy());
    (fetchResearchNotes as jest.Mock).mockResolvedValue(
      aResearchPage({ total: RESEARCH_PAGE + 1, items: many(RESEARCH_PAGE + 2).filter((n) => n.id !== 'note-0') }),
    );
    await view.rerender(<ResearchListView ctx={{ ...ctx, version: 1 }} />);
    await waitFor(() => expect(screen.queryByText('Site 0')).toBeNull());
    expect(fetchResearchNotes).toHaveBeenLastCalledWith({}, { kind: null, country: null, limit: RESEARCH_PAGE + 2, offset: 0 });
    expect(screen.getByText(`Site ${RESEARCH_PAGE + 1}`)).toBeTruthy();
  });

  it('reloads more than the server’s 200 in consecutive pages, so no loaded row vanishes', async () => {
    const all = many(300);
    (fetchResearchNotes as jest.Mock).mockImplementation(
      async (_client: unknown, args: { limit: number; offset: number }) =>
        aResearchPage({ total: 300, items: all.slice(args.offset, args.offset + Math.min(args.limit, 200)) }),
    );
    const ctx = context({ item: { kind: 'note', id: 'note-0', siteId: 'site-0' } });
    const { view } = await open(ctx);
    for (let page = 1; page < 5; page += 1) {
      await fireEvent.press(screen.getByLabelText('Show more'));
      await waitFor(() => expect(screen.getByText(`Site ${page * RESEARCH_PAGE + RESEARCH_PAGE - 1}`)).toBeTruthy());
    }
    (fetchResearchNotes as jest.Mock).mockClear();
    await view.rerender(<ResearchListView ctx={{ ...ctx, version: 1 }} />);
    await waitFor(() => expect(fetchResearchNotes).toHaveBeenCalledTimes(2));
    expect(fetchResearchNotes).toHaveBeenNthCalledWith(1, {}, { kind: null, country: null, limit: 200, offset: 0 });
    expect(fetchResearchNotes).toHaveBeenNthCalledWith(2, {}, { kind: null, country: null, limit: 50, offset: 200 });
    await waitFor(() => expect(screen.getByText('Site 249')).toBeTruthy());
    expect(screen.getByText('Site 0')).toBeTruthy();
    expect(screen.getByLabelText('Positions · Croatia, Site 0').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Show more')).toBeTruthy();
  });

  it('does not tell the rail a narrowed total once the narrowing is cleared', async () => {
    (fetchResearchNotes as jest.Mock).mockImplementation(async (_client: unknown, args: { kind: string | null }) =>
      aResearchPage({ total: args.kind === null ? 1122 : 41 }),
    );
    const { ctx } = await open();
    await fireEvent.press(screen.getByLabelText('Names, 41'));
    await waitFor(() => expect(fetchResearchNotes).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByLabelText('Names, 41'));
    await waitFor(() => expect(fetchResearchNotes).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByText('1122 open notes')).toBeTruthy());
    const counts = (ctx.setCount as jest.Mock).mock.calls.map((call) => call[1]);
    expect(counts).not.toContain(41);
    expect(counts.at(-1)).toBe(1122);
  });

  it('tells the rail how many notes are open, when nothing narrows the list', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage({ total: 1122 }));
    const { ctx } = await open();
    expect(ctx.setCount).toHaveBeenCalledWith('research', 1122);
    (ctx.setCount as jest.Mock).mockClear();
    await fireEvent.press(screen.getByLabelText('Names, 41'));
    await waitFor(() => expect(fetchResearchNotes).toHaveBeenCalledTimes(2));
    expect(ctx.setCount).not.toHaveBeenCalled();
  });

  it('says so when no note is open', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage({ total: 0, items: [] }));
    await open();
    expect(screen.getByText('No open notes')).toBeTruthy();
    expect(screen.getByText('No notes here.')).toBeTruthy();
  });

  it('renders a ragged row: no name, no note, no country', async () => {
    (fetchResearchNotes as jest.Mock).mockResolvedValue(
      aResearchPage({ items: [aResearchNote({ name: null, note: null, country: null, position: null, kind: 'unconfirmed' })] }),
    );
    await open();
    expect(screen.getByLabelText('Unconfirmed, Unnamed site')).toBeTruthy();
  });

  it('a read that cannot reach the server says so and offers Try again', async () => {
    (fetchResearchNotes as jest.Mock).mockRejectedValueOnce(new TypeError('network')).mockResolvedValue(aResearchPage());
    await render(<ResearchListView ctx={context()} />);
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText('Rt Example')).toBeTruthy());
  });

  it('a failed Show more keeps the rows and offers Try again', async () => {
    (fetchResearchNotes as jest.Mock)
      .mockResolvedValueOnce(aResearchPage({ total: RESEARCH_PAGE + 1, items: many(RESEARCH_PAGE) }))
      .mockRejectedValueOnce(new AdminCallError('admin_research_notes', { code: '' }))
      .mockResolvedValue(aResearchPage({ total: RESEARCH_PAGE + 1, items: many(1, RESEARCH_PAGE) }));
    await open();
    await fireEvent.press(screen.getByLabelText('Show more'));
    await waitFor(() => expect(screen.getByLabelText('Try again')).toBeTruthy());
    expect(screen.getByText('Site 0')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText(`Site ${RESEARCH_PAGE}`)).toBeTruthy());
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    (fetchResearchNotes as jest.Mock).mockResolvedValue(aResearchPage({ total: 1122, items: [aResearchNote({ siteId: OTHER_ID })] }));
    await render(<ResearchListView ctx={context()} />);
    await waitFor(() => expect(screen.getByLabelText('Názvy, 41')).toBeTruthy());
    expect(screen.getByLabelText('Nepotvrzeno, 728')).toBeTruthy();
    expect(screen.getByText('Polohy · Chorvatsko')).toBeTruthy();
    expect(screen.getByLabelText('Všechny země')).toBeTruthy();
  });
});
