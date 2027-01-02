import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { setActiveLanguage } from '../../i18n';
import { aQueueItem, HOUR, agoIso } from './adminFixtures';
import { WaitingList, WaitingListView, type WaitingFilter } from './WaitingList';
import type { QueueItem } from '../../cloud/admin';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { fetchQueue } from '../../cloud/admin';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({ ...jest.requireActual('../../cloud/admin'), fetchQueue: jest.fn() }));

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

const MIX: QueueItem[] = [
  aQueueItem({ placeId: 'a', name: 'Newer place', createdAt: agoIso(20 * HOUR), flagged: true, rejectedAt: agoIso(200 * HOUR) }),
  aQueueItem({ item: 'suggestion', placeId: 'b', editId: 'e1', name: 'Old suggestion', createdAt: agoIso(80 * HOUR), diverEmail: null, origin: 'import' }),
  aQueueItem({ item: 'report', kind: 'center', placeId: 'c', editId: 'e2', name: 'A centre', createdAt: agoIso(30 * HOUR), reason: 'personal' }),
  aQueueItem({ item: 'suggestion', placeId: 'd', editId: 'e3', name: 'Late', createdAt: agoIso(10 * HOUR), origin: 'late edit' }),
];

const names = () => screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);

function list(over: Partial<React.ComponentProps<typeof WaitingList>> = {}) {
  const props = { items: MIX, filter: 'all' as WaitingFilter, onFilter: jest.fn(), selected: null, onSelect: jest.fn(), ...over };
  return { props, view: <WaitingList {...props} /> };
}

describe('WaitingList', () => {
  it('orders the rows oldest first, with the kicker, who it is from and the marks', async () => {
    await render(list().view);
    const labels = names().filter((l) => l.includes(' · '));
    expect(labels[0]).toBe('Suggestion · site · 3 days, Old suggestion');
    expect(labels[1]).toBe('Report · centre · 1 day, A centre');
    expect(labels[2]).toBe('New site · 20 hours, Newer place');
    expect(labels[3]).toBe('Suggestion · site · 10 hours, Late');
    // who: an import has nobody, so OpenStreetMap
    expect(screen.getByText('OpenStreetMap')).toBeTruthy();
    expect(screen.getAllByText('ana@example.com').length).toBe(3);
    for (const mark of ['Listed word', 'Not added before', 'OpenStreetMap import', 'Personal details', 'Late edit']) {
      expect(screen.getByText(mark)).toBeTruthy();
    }
  });

  it('marks a suggestion or report whose place was merged or hidden', async () => {
    const items = [
      aQueueItem({ item: 'suggestion', placeId: 'm', editId: 'e5', name: 'Merged one', placeStatus: 'merged' }),
      aQueueItem({ item: 'report', placeId: 'h', editId: 'e6', name: 'Hidden one', placeStatus: 'hidden', reason: 'spam' }),
      aQueueItem({ item: 'suggestion', placeId: 'l', editId: 'e7', name: 'Live one', placeStatus: 'active' }),
    ];
    await render(list({ items }).view);
    expect(screen.getAllByText('Place merged').length).toBe(1);
    expect(screen.getAllByText('Place hidden').length).toBe(1);
  });

  it('says how many wait and for how long the oldest has', async () => {
    await render(list().view);
    expect(screen.getByText('4 waiting · the oldest for 3 days')).toBeTruthy();
  });

  it('shows the chips with the counts of the whole queue and narrows by the chosen one', async () => {
    const view = await render(list().view);
    expect(screen.getByLabelText('All, 4')).toBeTruthy();
    expect(screen.getByLabelText('New places, 1')).toBeTruthy();
    expect(screen.getByLabelText('Suggestions, 2')).toBeTruthy();
    expect(screen.getByLabelText('Reports, 1')).toBeTruthy();
    await view.rerender(list({ filter: 'suggestions' }).view);
    expect(screen.queryByText('Newer place')).toBeNull();
    expect(screen.getByText('Old suggestion')).toBeTruthy();
    expect(screen.getByText('Late')).toBeTruthy();
    // the counts stay those of the queue
    expect(screen.getByLabelText('All, 4')).toBeTruthy();
    expect(screen.getByLabelText('Suggestions, 2').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  });

  it('reports a chip press and a row press', async () => {
    const { props, view } = list();
    await render(view);
    await fireEvent.press(screen.getByLabelText('Reports, 1'));
    expect(props.onFilter).toHaveBeenCalledWith('reports');
    await fireEvent.press(screen.getByLabelText('New site · 20 hours, Newer place'));
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'place', placeKind: 'site', id: 'a' });
    // a suggestion or report is addressed by its own id
    await fireEvent.press(screen.getByLabelText('Report · centre · 1 day, A centre'));
    expect(props.onSelect).toHaveBeenLastCalledWith({ kind: 'report', placeKind: 'center', id: 'e2' });
  });

  it('marks the selected row', async () => {
    await render(list({ selected: { kind: 'report', placeKind: 'center', id: 'e2' } }).view);
    expect(screen.getByLabelText('Report · centre · 1 day, A centre').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(screen.getByLabelText('New site · 20 hours, Newer place').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: false }),
    );
  });

  it('says nothing waits, for an empty queue and for an empty chip', async () => {
    const view = await render(list({ items: [] }).view);
    expect(screen.getByText('Nothing waits.')).toBeTruthy();
    expect(screen.getByText('Nothing waiting')).toBeTruthy();
    await view.rerender(list({ items: [MIX[0] as QueueItem], filter: 'reports' }).view);
    expect(screen.getByText('Nothing waits.')).toBeTruthy();
  });

  it('draws a row with no name, no time and a reason it does not know', async () => {
    const odd = aQueueItem({ item: 'report', editId: 'x', name: null, createdAt: null, reason: 'something else', diverEmail: null });
    // nobody and not an import: a diver whose address is not known, never OpenStreetMap
    await render(list({ items: [odd] }).view);
    expect(screen.getByText('Unnamed site')).toBeTruthy();
    expect(screen.getByText('Report · site')).toBeTruthy();
    expect(screen.getByText('Other')).toBeTruthy();
    expect(screen.getByText('From a diver')).toBeTruthy();
    expect(screen.queryByText('OpenStreetMap')).toBeNull();
  });

  it('says the list in Czech', async () => {
    setActiveLanguage('cs');
    await render(list().view);
    expect(screen.getByText('Čeká')).toBeTruthy();
    expect(screen.getByText('4 čekají · nejdéle 3 dny')).toBeTruthy();
    expect(screen.getByText('Návrh · lokalita · 3 dny')).toBeTruthy();
    expect(screen.getByText('Slovo ze seznamu')).toBeTruthy();
  });
});

function context(over: Partial<AdminSlotContext> = {}): AdminSlotContext {
  return { view: 'waiting', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn(), ...over };
}

describe('WaitingListView', () => {
  it('fetches the queue, tells the rail how many wait and opens a row', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue(MIX);
    const ctx = context();
    await render(<WaitingListView ctx={ctx} />);
    await waitFor(() => expect(screen.getByText('Newer place')).toBeTruthy());
    expect(ctx.setCount).toHaveBeenCalledWith('waiting', 4);
    await fireEvent.press(screen.getByLabelText('New site · 20 hours, Newer place'));
    expect(ctx.open).toHaveBeenCalledWith({ kind: 'place', placeKind: 'site', id: 'a' });
  });

  it('fetches again when a pane acted, and keeps the chip and the rows meanwhile', async () => {
    (fetchQueue as jest.Mock).mockResolvedValue(MIX);
    const view = await render(<WaitingListView ctx={context()} />);
    await waitFor(() => expect(screen.getByText('Newer place')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Suggestions, 2'));
    let release: (rows: QueueItem[]) => void = () => {};
    (fetchQueue as jest.Mock).mockReturnValue(new Promise<QueueItem[]>((resolve) => (release = resolve)));
    await view.rerender(<WaitingListView ctx={context({ version: 1 })} />);
    // not blank while it loads
    expect(screen.getByText('Old suggestion')).toBeTruthy();
    release([MIX[1] as QueueItem]);
    await waitFor(() => expect(screen.queryByText('Late')).toBeNull());
    expect(screen.getByText('Old suggestion')).toBeTruthy();
    expect(fetchQueue).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Suggestions, 1').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  });

  it('says it could not reach the server, and asks again', async () => {
    const { AdminCallError } = jest.requireActual('../../cloud/admin');
    (fetchQueue as jest.Mock).mockRejectedValueOnce(new AdminCallError('admin_queue', { message: 'Failed to fetch' }));
    await render(<WaitingListView ctx={context()} />);
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
    (fetchQueue as jest.Mock).mockResolvedValue([]);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText('Nothing waits.')).toBeTruthy());
  });
});

/** #147: a name or username with a word from the list waits as an item of its own, and opens the diver. */
describe('WaitingList: names', () => {
  const DIVER = '0192f3c0-6666-7000-8000-000000000006';
  const named = aQueueItem({
    item: 'name', which: 'name', name: 'Captain Hook', placeId: DIVER, editId: DIVER, diver: DIVER,
    diverEmail: 'hook@example.com', diverUsername: 'diver48213', diverName: 'Captain Hook', flagged: true, createdAt: agoIso(5 * HOUR),
  });
  const handle = aQueueItem({
    item: 'name', which: 'username', name: 'kapitan.hook', placeId: DIVER, editId: DIVER, diver: DIVER,
    diverEmail: 'hook@example.com', diverUsername: 'kapitan.hook', diverName: null, flagged: true, createdAt: agoIso(6 * HOUR),
  });

  it('draws a listed name with its kind, its words, the username and the mark, never the address', async () => {
    await render(list({ items: [...MIX, named] }).view);
    expect(names()).toContain('Name · 5 hours, Captain Hook');
    expect(screen.getByText('@diver48213')).toBeTruthy();
    expect(screen.queryByText('hook@example.com')).toBeNull();
  });

  it('draws a listed username with its @, and no line of who', async () => {
    await render(list({ items: [handle] }).view);
    expect(names()).toContain('Username · 6 hours, @kapitan.hook');
    expect(screen.queryByText('hook@example.com')).toBeNull();
  });

  it('has a Names chip only while a name waits, and it narrows to them', async () => {
    const { props, view } = list({ items: [...MIX, named] });
    await render(view);
    await fireEvent.press(screen.getByLabelText('Names, 1'));
    expect(props.onFilter).toHaveBeenCalledWith('names');
    await cleanup();
    await render(list().view);
    expect(screen.queryByLabelText(/^Names, /u)).toBeNull();
  });

  /** Found in the PR's review: both items carry the account as their id, so one key stood for two rows and
   * React left one of them behind when a chip changed the list. */
  it('keeps a diver’s name and username apart as the chips change', async () => {
    const items = [aQueueItem({ placeId: 'p', name: 'A place', createdAt: agoIso(20 * HOUR) }), handle, named];
    const rows = () => names().filter((label) => label.includes(' · '));
    const place = 'New site · 20 hours, A place';
    const both = ['Username · 6 hours, @kapitan.hook', 'Name · 5 hours, Captain Hook'];
    const view = await render(list({ items }).view);
    expect(rows()).toEqual([place, ...both]);
    await view.rerender(list({ items, filter: 'names' }).view);
    expect(rows()).toEqual(both);
    await view.rerender(list({ items, filter: 'places' }).view);
    expect(rows()).toEqual([place]);
    await view.rerender(list({ items }).view);
    expect(rows()).toEqual([place, ...both]);
  });

  it('opens the diver’s page', async () => {
    const { props, view } = list({ items: [named] });
    await render(view);
    await fireEvent.press(screen.getByLabelText('Name · 5 hours, Captain Hook'));
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'diver', id: DIVER });
  });

  it('names who a suggestion is from by username when the diver has one', async () => {
    await render(list({ items: [aQueueItem({ item: 'suggestion', editId: 'e9', diverUsername: 'petr_d' })] }).view);
    expect(screen.getByText('@petr_d')).toBeTruthy();
    expect(screen.queryByText('ana@example.com')).toBeNull();
  });
});

describe('a review in the list (#43)', () => {
  const reported = aQueueItem({
    item: 'review', editId: 'r1', name: 'Rt Example', createdAt: agoIso(3 * HOUR), origin: 'report', reason: 'other', approvals: 2, flagged: true, diverUsername: 'pat.b', placeStatus: 'active',
  });
  const word = aQueueItem({ item: 'review', kind: 'center', editId: 'r2', name: 'A centre', createdAt: agoIso(2 * HOUR), origin: 'word', flagged: true, diverUsername: 'ana.m', placeStatus: 'active' });
  const update = aQueueItem({ item: 'review', editId: 'r3', name: 'Third', createdAt: agoIso(HOUR), origin: 'update', flagged: true, diverUsername: 'ana.m', placeStatus: 'active' });

  it('says why it waits, and who reported or wrote it', async () => {
    await render(list({ items: [reported, word, update] }).view);
    expect(names().filter((label) => label.includes(' · '))).toEqual([
      'Report · review · 3 hours, Rt Example',
      'Review · a listed word · 2 hours, A centre',
      'Review · an update · 1 hour, Third',
    ]);

    expect(screen.getByText('Reported by @pat.b')).toBeTruthy();
    expect(screen.getAllByText('@ana.m')).toHaveLength(2);
    await cleanup();
    await render(list({ items: [{ ...word, origin: 'again', flagged: false }] }).view);
    expect(names()).toContain('Review · written again · 2 hours, A centre');
  });

  it('has the reason and the number of reports as marks, and the listed word where the kicker does not say it', async () => {
    await render(list({ items: [reported] }).view);
    for (const mark of ['Other', '2 reports', 'Listed word']) expect(screen.getByText(mark)).toBeTruthy();
    await cleanup();
    await render(list({ items: [word, { ...update, flagged: false }] }).view);
    for (const mark of ['Other', 'Listed word']) expect(screen.queryByText(mark)).toBeNull();
    await cleanup();
    await render(list({ items: [update] }).view);
    expect(screen.getByText('Listed word')).toBeTruthy();
  });

  it('has a chip of its own, and opens by the review’s id', async () => {
    const { props, view } = list({ items: [...MIX, word] });
    await render(view);
    expect(screen.getByLabelText('Reports, 1')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Reviews, 1'));
    expect(props.onFilter).toHaveBeenCalledWith('reviews');
    await fireEvent.press(screen.getByLabelText('Review · a listed word · 2 hours, A centre'));
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'review', placeKind: 'center', id: 'r2' });
  });
});
