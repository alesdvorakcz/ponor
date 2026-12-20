import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { fetchDivers, setTrustedAfter, type Diver } from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { aDiver, aDiverPage, DIVER_ID } from './adminFixtures';
import { DIVERS_PAGE, DiversListView } from './DiversList';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchDivers: jest.fn(),
  setTrustedAfter: jest.fn(),
}));

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

function context(over: Partial<AdminSlotContext> = {}): AdminSlotContext {
  return { view: 'divers', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn(), ...over };
}

const many = (count: number, from = 0): Diver[] =>
  Array.from({ length: count }, (_, i) => aDiver({ userId: `diver-${from + i}`, email: `diver${from + i}@example.org` }));

const nothing = { approved: 0, inReview: 0, suggestions: 0, suggestionsApplied: 0, reports: 0 };

async function open(ctx = context()) {
  const view = await render(<DiversListView ctx={ctx} />);
  await waitFor(() => expect(screen.getByText('Divers')).toBeTruthy());
  return { ctx, view };
}

describe('DiversListView', () => {
  it('asks for the first page of all accounts and shows the counts in the subtitle', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage());
    await open();
    expect(fetchDivers).toHaveBeenCalledWith({}, { filter: 'all', query: null, limit: DIVERS_PAGE, offset: 0 });
    expect(screen.getByText('214 accounts · 9 trusted · 1 suspended')).toBeTruthy();
  });

  it('searches by address once the typing pauses, trimmed, and lists all again when it is blank', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage());
    await open();
    const field = screen.getByLabelText('Find a diver by name, username or address');
    await fireEvent.changeText(field, ' a');
    await fireEvent.changeText(field, ' ana ');
    await waitFor(() =>
      expect(fetchDivers).toHaveBeenCalledWith({}, { filter: 'all', query: 'ana', limit: DIVERS_PAGE, offset: 0 }),
    );
    expect((fetchDivers as jest.Mock).mock.calls.filter(([, args]) => args.query !== null)).toHaveLength(1);
    await fireEvent.changeText(field, '  ');
    await waitFor(() => expect(fetchDivers).toHaveBeenLastCalledWith({}, { filter: 'all', query: null, limit: DIVERS_PAGE, offset: 0 }));
  });

  it('keeps the accounts figure of the whole list while a search narrows it', async () => {
    (fetchDivers as jest.Mock).mockImplementation(async (_client, args) =>
      args.query === null ? aDiverPage({ total: 214 }) : aDiverPage({ total: 2 }),
    );
    await open();
    await fireEvent.changeText(screen.getByLabelText('Find a diver by name, username or address'), 'ana');
    await waitFor(() => expect(fetchDivers).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('214 accounts · 9 trusted · 1 suspended')).toBeTruthy();
  });

  it('draws a row as the sign-in address, the record, and a mark for a trusted or suspended diver', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(
      aDiverPage({
        items: [
          aDiver(),
          aDiver({ userId: 'b', email: 'mir@example.net', trusted: true, ...nothing, approved: 5, notAdded: 1 }),
          aDiver({ userId: 'c', email: 'sam@example.net', suspendedAt: '2026-12-11T10:00:00Z', ...nothing, notAdded: 1 }),
          aDiver({ userId: 'd', email: 'new@example.org', ...nothing }),
        ],
      }),
    );
    await open();
    expect(screen.getByText('ana.marin@example.com')).toBeTruthy();
    expect(screen.getByText('2 approved · 1 in review · 4 suggestions · 3 applied · 1 report')).toBeTruthy();
    expect(screen.getByLabelText('mir@example.net, Trusted, 5 approved · 1 not added')).toBeTruthy();
    expect(screen.getByLabelText('sam@example.net, Suspended, 1 not added')).toBeTruthy();
    expect(screen.getByText('No contributions yet')).toBeTruthy();
  });

  /** #147: the name with the username under it, or the username alone; never the address once there is one. */
  it('names a diver by name and username rather than the address', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(
      aDiverPage({
        items: [
          aDiver({ username: 'ana.marin', name: 'Ana Marín' }),
          aDiver({ userId: 'b', email: 'mir@example.net', username: 'bublina', name: null, ...nothing }),
        ],
      }),
    );
    await open();
    expect(screen.getByText('Ana Marín')).toBeTruthy();
    expect(screen.getByText('@ana.marin')).toBeTruthy();
    expect(screen.getByText('@bublina')).toBeTruthy();
    expect(screen.queryByText('ana.marin@example.com')).toBeNull();
    expect(screen.queryByText('mir@example.net')).toBeNull();
  });

  it('opens a diver by id and marks the open one', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage());
    const ctx = context({ item: { kind: 'diver', id: DIVER_ID } });
    await open(ctx);
    const row = screen.getByLabelText(/^ana\.marin@example\.com/u);
    expect(row.props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(row);
    expect(ctx.open).toHaveBeenCalledWith({ kind: 'diver', id: DIVER_ID });
  });

  it('asks for each filter chip, and the first page again', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage());
    await open();
    for (const [label, filter] of [
      ['Contributed', 'contributed'],
      ['Trusted, 9', 'trusted'],
      ['Suspended, 1', 'suspended'],
      ['All', 'all'],
    ] as const) {
      await fireEvent.press(screen.getByLabelText(label));
      await waitFor(() =>
        expect(fetchDivers).toHaveBeenLastCalledWith({}, { filter, query: null, limit: DIVERS_PAGE, offset: 0 }),
      );
      expect(screen.getByLabelText(label).props.accessibilityState).toMatchObject({ selected: true });
    }
  });

  it('shows the ring while a chip change reads, then the rows', async () => {
    (fetchDivers as jest.Mock).mockResolvedValueOnce(aDiverPage());
    await open();
    let answer: (page: ReturnType<typeof aDiverPage>) => void = () => {};
    (fetchDivers as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByLabelText('Contributed'));
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    expect(screen.queryByText('Nobody here.')).toBeNull();
    await act(async () => answer(aDiverPage({ items: [aDiver({ userId: 'z', email: 'zed@example.org' })] })));
    expect(screen.getByText('zed@example.org')).toBeTruthy();
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('does not ring Show more for a background re-read', async () => {
    (fetchDivers as jest.Mock).mockResolvedValueOnce(aDiverPage({ total: DIVERS_PAGE + 3, items: many(DIVERS_PAGE) }));
    const { view, ctx } = await open();
    (fetchDivers as jest.Mock).mockReturnValue(new Promise(() => {}));
    await view.rerender(<DiversListView ctx={{ ...ctx, version: 1 }} />);
    expect(screen.getByLabelText('Show more').props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('shows the ring on Show more while its page is on its way', async () => {
    (fetchDivers as jest.Mock).mockResolvedValueOnce(aDiverPage({ total: DIVERS_PAGE + 3, items: many(DIVERS_PAGE) }));
    await open();
    let answer: (page: ReturnType<typeof aDiverPage>) => void = () => {};
    (fetchDivers as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByLabelText('Show more'));
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    expect(screen.getByLabelText('Show more').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await act(async () => answer(aDiverPage({ total: DIVERS_PAGE + 3, items: many(3, DIVERS_PAGE) })));
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('says so when a chip has nobody', async () => {
    (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ total: 0, items: [] }));
    await open();
    expect(screen.getByText('Nobody here.')).toBeTruthy();
  });

  describe('the threshold stepper', () => {
    it('shows the threshold and sets one more or one fewer, then reads the list again', async () => {
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 3 }));
      (setTrustedAfter as jest.Mock).mockResolvedValue(undefined);
      await open();
      expect(screen.getByText('Trusted after')).toBeTruthy();
      expect(screen.getByLabelText('Trusted after 3 approved places')).toBeTruthy();
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 4, trusted: 7 }));
      await fireEvent.press(screen.getByLabelText('One more'));
      await waitFor(() => expect(setTrustedAfter).toHaveBeenCalledWith({}, 4));
      await waitFor(() => expect(screen.getByLabelText('Trusted after 4 approved places')).toBeTruthy());
      expect(screen.getByText('214 accounts · 7 trusted · 1 suspended')).toBeTruthy();
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 3, trusted: 9 }));
      await fireEvent.press(screen.getByLabelText('One fewer'));
      await waitFor(() => expect(setTrustedAfter).toHaveBeenLastCalledWith({}, 3));
    });

    it('never goes below 1', async () => {
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 1 }));
      await open();
      await fireEvent.press(screen.getByLabelText('One fewer'));
      expect(setTrustedAfter).not.toHaveBeenCalled();
      expect(screen.getByLabelText('One fewer').props.accessibilityState).toMatchObject({ disabled: true });
    });

    it('never goes above 100', async () => {
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 100 }));
      await open();
      await fireEvent.press(screen.getByLabelText('One more'));
      expect(setTrustedAfter).not.toHaveBeenCalled();
      expect(screen.getByLabelText('One more').props.accessibilityState).toMatchObject({ disabled: true });
    });

    it('a double press makes one call', async () => {
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 3 }));
      (setTrustedAfter as jest.Mock).mockResolvedValue(undefined);
      await open();
      await doubleTap(screen.getByLabelText('One more'));
      await waitFor(() => expect(setTrustedAfter).toHaveBeenCalledTimes(1));
    });

    it('says why when the server turns the change away, and keeps the number', async () => {
      (fetchDivers as jest.Mock).mockResolvedValue(aDiverPage({ threshold: 3 }));
      (setTrustedAfter as jest.Mock).mockRejectedValue(new Error('x'));
      await open();
      await fireEvent.press(screen.getByLabelText('One more'));
      expect(await screen.findByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy();
      expect(screen.getByLabelText('Trusted after 3 approved places')).toBeTruthy();
    });
  });

  describe('paging', () => {
    it('pages with Show more: the offset grows, and the list keeps its rows and the open diver', async () => {
      (fetchDivers as jest.Mock)
        .mockResolvedValueOnce(aDiverPage({ total: DIVERS_PAGE + 3, items: many(DIVERS_PAGE) }))
        .mockResolvedValueOnce(aDiverPage({ total: DIVERS_PAGE + 3, items: many(3, DIVERS_PAGE) }));
      const ctx = context({ item: { kind: 'diver', id: 'diver-0' } });
      await open(ctx);
      await fireEvent.press(screen.getByLabelText('Show more'));
      await waitFor(() => expect(screen.getByText(`diver${DIVERS_PAGE + 2}@example.org`)).toBeTruthy());
      expect(fetchDivers).toHaveBeenLastCalledWith({}, { filter: 'all', query: null, limit: DIVERS_PAGE, offset: DIVERS_PAGE });
      expect(screen.getByText('diver0@example.org')).toBeTruthy();
      expect(screen.getByLabelText(/^diver0@example\.org/u).props.accessibilityState).toMatchObject({ selected: true });
      expect(screen.queryByLabelText('Show more')).toBeNull();
    });

    it('keeps the rows and does not flash empty while an act in the pane reloads the list', async () => {
      (fetchDivers as jest.Mock)
        .mockResolvedValueOnce(aDiverPage({ total: DIVERS_PAGE + 2, items: many(DIVERS_PAGE) }))
        .mockResolvedValueOnce(aDiverPage({ total: DIVERS_PAGE + 2, items: many(2, DIVERS_PAGE) }));
      const ctx = context();
      const { view } = await open(ctx);
      await fireEvent.press(screen.getByLabelText('Show more'));
      await waitFor(() => expect(screen.getByText(`diver${DIVERS_PAGE + 1}@example.org`)).toBeTruthy());
      let release: (page: ReturnType<typeof aDiverPage>) => void = () => {};
      (fetchDivers as jest.Mock).mockReturnValue(new Promise((resolve) => (release = resolve)));
      await view.rerender(<DiversListView ctx={{ ...ctx, version: 1 }} />);
      expect(screen.getByText('diver0@example.org')).toBeTruthy();
      expect(screen.queryByText('Nobody here.')).toBeNull();
      release(aDiverPage({ total: DIVERS_PAGE + 2, items: many(DIVERS_PAGE + 2) }));
      await waitFor(() =>
        expect(fetchDivers).toHaveBeenLastCalledWith({}, { filter: 'all', query: null, limit: DIVERS_PAGE + 2, offset: 0 }),
      );
      await waitFor(() => expect(screen.getByText(`diver${DIVERS_PAGE + 1}@example.org`)).toBeTruthy());
    });

    // Eleven presses of Show more draw up to 600 rows: about 2 s on a laptop, past Jest's 5 s default on CI.
    it('reloads more than the server’s 500 in consecutive calls', async () => {
      const all = many(600);
      (fetchDivers as jest.Mock).mockImplementation(async (_c: unknown, args: { limit: number; offset: number }) =>
        aDiverPage({ total: 600, items: all.slice(args.offset, args.offset + Math.min(args.limit, 500)) }),
      );
      const ctx = context();
      const { view } = await open(ctx);
      for (let page = 1; page < 12; page += 1) {
        await fireEvent.press(screen.getByLabelText('Show more'));
        await waitFor(() =>
          expect(screen.getByText(`diver${page * DIVERS_PAGE + DIVERS_PAGE - 1}@example.org`)).toBeTruthy(),
        );
      }
      (fetchDivers as jest.Mock).mockClear();
      await view.rerender(<DiversListView ctx={{ ...ctx, version: 1 }} />);
      await waitFor(() => expect(fetchDivers).toHaveBeenCalledTimes(2));
      expect(fetchDivers).toHaveBeenNthCalledWith(1, {}, { filter: 'all', query: null, limit: 500, offset: 0 });
      expect(fetchDivers).toHaveBeenNthCalledWith(2, {}, { filter: 'all', query: null, limit: DIVERS_PAGE * 12 - 500, offset: 500 });
    }, 30_000);
  });

  it('shows the refusal in its words when the first read is turned away', async () => {
    (fetchDivers as jest.Mock).mockRejectedValue(new Error('x'));
    await render(<DiversListView ctx={context()} />);
    expect(await screen.findByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy();
    expect(screen.getByLabelText('Try again')).toBeTruthy();
  });
});
