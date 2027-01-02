import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import { AdminCallError, dismissReview, fetchDiver, fetchReview, hideReview, showReview, suspendDiver, type AdminReview } from '../../cloud/admin';
import type { ReviewState, ReviewUpdate } from '../../cloud/reviews';
import { setActiveLanguage } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { doubleTap } from '../../testing/doubleTap';
import { aDiver, anAdminReview, aReview, DIVER_ID, EDIT_ID, NOTE_ID, OTHER_ID } from './adminFixtures';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { ReviewDecision } from './ReviewDecision';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchReview: jest.fn(),
  fetchDiver: jest.fn(),
  hideReview: jest.fn(),
  showReview: jest.fn(),
  dismissReview: jest.fn(),
  suspendDiver: jest.fn(),
}));

const WORDS = 'A fine wall, with a current on the outer side.';
const REPORTS = [expect.objectContaining({ id: NOTE_ID, reason: 'other', note: 'This is about another wreck.' })];
const UPDATE_ID = '0192f3c0-bbbb-7000-8000-00000000000b';
const at = (state: ReviewState, hiddenReason: string | null = null) => ({ state, hiddenReason, editableUntil: null });
const update = (state: ReviewState, hiddenReason: string | null = null): ReviewUpdate => ({
  id: UPDATE_ID, day: '2026-06-01', words: 'The buoy is back.', rating: null, standing: at(state, hiddenReason),
});
const held = (over: Partial<AdminReview> = {}) => anAdminReview({ reports: [], review: aReview({ standing: at('held') }), ...over });
const refused = (code: string) => new AdminCallError('admin_x', { code });
const answers = (...loaded: AdminReview[]) => {
  (fetchReview as jest.Mock).mockReset();
  loaded.forEach((one) => (fetchReview as jest.Mock).mockResolvedValueOnce(one));
  (fetchReview as jest.Mock).mockResolvedValue(loaded[loaded.length - 1]);
};

beforeEach(() => {
  answers(anAdminReview());
  (fetchDiver as jest.Mock).mockResolvedValue(aDiver({ name: 'Ana M.', username: 'ana.m', reviewsTotal: 7 }));
  for (const act of [hideReview, showReview, dismissReview]) (act as jest.Mock).mockResolvedValue(undefined);
  (suspendDiver as jest.Mock).mockResolvedValue({ places: 0, suggestions: 0, reports: 0 });
});

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

function Pane({ ctx }: { ctx: AdminSlotContext }) {
  const [store] = useState(createOverlayStore);
  return (
    <AdminOverlayContext.Provider value={store}>
      <ReviewDecision item={{ placeKind: 'site', id: EDIT_ID }} ctx={ctx} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function open() {
  const ctx: AdminSlotContext = { view: 'waiting', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed: jest.fn() };
  await render(<Pane ctx={ctx} />);
  await waitFor(() => expect(screen.getByRole('header')).toBeTruthy());
  return ctx;
}

const labels = (...names: string[]) => names.filter((name) => screen.queryByLabelText(name) !== null);
const ALL = ['Show it', 'Show it again', 'Hide review…', 'Dismiss report', 'Suspend diver…'];

describe('ReviewDecision', () => {
  it('shows who reported it and why, the writer’s record, the review and the note', async () => {
    await open();
    expect(screen.getByText('Report · review')).toBeTruthy();
    expect(screen.getByText('Rt Example')).toBeTruthy();
    expect(screen.getByText('Reported by @pat.b as Something else · 3 hours ago')).toBeTruthy();
    expect(screen.getByText('By @ana.m · 7 reviews, 1 hidden before')).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(screen.getByText('This is about another wreck.')).toBeTruthy();
    expect(labels(...ALL)).toEqual(['Hide review…', 'Dismiss report', 'Suspend diver…']);
  });

  it('names whose note is whose when several reported it', async () => {
    answers(anAdminReview({
      reports: [
        ...anAdminReview().reports,
        { id: OTHER_ID, reason: 'strange', note: null, createdAt: null, username: null, email: null },
      ],
    }));
    await open();
    expect(screen.getByText('Reported by A diver as Something else')).toBeTruthy();
    expect(screen.getByText('The note of @pat.b')).toBeTruthy();
    expect(screen.getByLabelText('Dismiss 2 reports')).toBeTruthy();
  });

  it('dismisses the reports once on a double press, reads the review again and tells the list', async () => {
    answers(anAdminReview(), anAdminReview({ reports: [] }));
    const ctx = await open();
    await doubleTap(screen.getByLabelText('Dismiss report'));
    await waitFor(() => expect(screen.getByText('Dismissed. The review stays and the report has closed.')).toBeTruthy());
    expect(dismissReview).toHaveBeenCalledTimes(1);
    expect(dismissReview).toHaveBeenCalledWith({}, EDIT_ID, REPORTS, WORDS);
    expect(ctx.changed).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(labels(...ALL)).toEqual(['Hide review…', 'Suspend diver…']));
  });

  it('hides only with a reason, which goes with the words on the screen, and offers to show it again', async () => {
    answers(anAdminReview(), anAdminReview({ reports: [], review: aReview({ standing: at('hidden', 'Another wreck.') }) }));
    await open();
    await fireEvent.press(screen.getByLabelText('Hide review…'));
    expect(screen.getByText(/its rating stops counting\. You can show it again\. The report closes as done\./u)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Hide'));
    await fireEvent.changeText(screen.getByLabelText('Your reason · @ana.m reads it'), '   ');
    await fireEvent.press(screen.getByLabelText('Hide'));
    expect(hideReview).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Your reason · @ana.m reads it'), ' Another wreck. ');
    await fireEvent.press(screen.getByLabelText('Hide'));
    await waitFor(() => expect(hideReview).toHaveBeenCalledWith({}, EDIT_ID, { reason: 'Another wreck.', words: WORDS, update: undefined, reports: REPORTS }));
    await waitFor(() => expect(screen.getByText('Hidden. @ana.m reads your reason at their review.')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Hidden. They read: “Another wreck.”')).toBeTruthy());
    expect(labels(...ALL)).toEqual(['Show it again', 'Suspend diver…']);
  });

  it('starts every reason empty', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Hide review…'));
    await fireEvent.changeText(screen.getByLabelText('Your reason · @ana.m reads it'), 'Left from before');
    await fireEvent.press(screen.getByLabelText('Cancel'));
    await fireEvent.press(screen.getByLabelText('Hide review…'));
    await fireEvent.press(screen.getByLabelText('Hide'));
    expect(hideReview).not.toHaveBeenCalled();
  });

  it('shows a held one, with the words the admin read', async () => {
    answers(held(), anAdminReview({ reports: [] }));
    await open();
    expect(screen.getByText('Review · a word from your list')).toBeTruthy();
    expect(screen.getByText('Nobody else sees it until you decide · 3 hours')).toBeTruthy();
    expect(labels(...ALL)).toEqual(['Show it', 'Hide review…', 'Suspend diver…']);
    await fireEvent.press(screen.getByLabelText('Show it'));
    await waitFor(() => expect(showReview).toHaveBeenCalledWith({}, EDIT_ID, WORDS));
    await waitFor(() => expect(screen.getByText('Shown. Everybody reads it now.')).toBeTruthy());
  });

  it('says that the words changed meanwhile, and shows the new ones', async () => {
    answers(held(), held({ review: aReview({ words: 'New words.', standing: at('held') }) }));
    (showReview as jest.Mock).mockRejectedValue(refused('55000'));
    const ctx = await open();
    await fireEvent.press(screen.getByLabelText('Show it'));
    await waitFor(() => expect(screen.getByText('Not shown: it changed meanwhile. Look at it again, then decide.')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('New words.')).toBeTruthy());
    expect(ctx.changed).toHaveBeenCalledTimes(1);
  });

  it('keeps the review and says so when the server cannot be reached', async () => {
    (dismissReview as jest.Mock).mockRejectedValue(new Error('offline'));
    const ctx = await open();
    await fireEvent.press(screen.getByLabelText('Dismiss report'));
    await waitFor(() => expect(screen.getByText(/^Not dismissed: /u)).toBeTruthy());
    expect(fetchReview).toHaveBeenCalledTimes(1);
    expect(ctx.changed).not.toHaveBeenCalled();
  });

  it('keeps the dialog and the typed reason when the server cannot be reached, and sends it on the next press', async () => {
    (hideReview as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await open();
    await fireEvent.press(screen.getByLabelText('Hide review…'));
    await fireEvent.changeText(screen.getByLabelText('Your reason · @ana.m reads it'), 'Another wreck.');
    await fireEvent.press(screen.getByLabelText('Hide'));
    await waitFor(() => expect(screen.getByText(/^Not hidden: /u)).toBeTruthy());
    expect(screen.getByDisplayValue('Another wreck.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Hide'));
    await waitFor(() => expect(hideReview).toHaveBeenCalledTimes(2));
    expect(hideReview).toHaveBeenLastCalledWith({}, EDIT_ID, { reason: 'Another wreck.', words: WORDS, update: undefined, reports: REPORTS });
    await waitFor(() => expect(screen.queryByLabelText('Your reason · @ana.m reads it')).toBeNull());
  });

  it('closes the dialog when the review changed meanwhile, since the reason was for other words', async () => {
    (hideReview as jest.Mock).mockRejectedValue(refused('55000'));
    await open();
    await fireEvent.press(screen.getByLabelText('Hide review…'));
    await fireEvent.changeText(screen.getByLabelText('Your reason · @ana.m reads it'), 'Another wreck.');
    await fireEvent.press(screen.getByLabelText('Hide'));
    await waitFor(() => expect(screen.getByText(/^Not hidden: it changed meanwhile/u)).toBeTruthy());
    expect(screen.queryByLabelText('Your reason · @ana.m reads it')).toBeNull();
  });

  it('says so when it could not be read again after an act, and reads it on a press', async () => {
    (fetchReview as jest.Mock).mockReset();
    (fetchReview as jest.Mock)
      .mockResolvedValueOnce(anAdminReview())
      .mockRejectedValueOnce(new AdminCallError('admin_review', new Error('offline')))
      .mockResolvedValue(anAdminReview({ reports: [] }));
    await open();
    await fireEvent.press(screen.getByLabelText('Dismiss report'));
    const stale = 'The server could not be reached again, so this may be out of date.';
    await waitFor(() => expect(screen.getByText(stale)).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.queryByText(stale)).toBeNull());
    expect(screen.queryByLabelText('Dismiss report')).toBeNull();
  });

  it('never says that everybody reads what something else still keeps from them', async () => {
    const only = 'Shown, but others can’t read it yet. The reason is below.';
    const writer = { ...anAdminReview().writer!, suspendedAt: '2027-01-02T10:00:00Z' };
    answers(held({ writer }));
    await open();
    await fireEvent.press(screen.getByLabelText('Show it'));
    await waitFor(() => expect(screen.getByText(only)).toBeTruthy());
    await cleanup();
    answers(held({ place: { name: 'Rt Example', status: 'pending' } }));
    await open();
    await fireEvent.press(screen.getByLabelText('Show it'));
    await waitFor(() => expect(screen.getByText(only)).toBeTruthy());
    await cleanup();
    answers(held({ review: aReview({ standing: at('held'), updates: [update('held')] }) }));
    await open();
    await fireEvent.press(screen.getByLabelText('Show this update'));
    await waitFor(() => expect(screen.getByText(only)).toBeTruthy());
  });

  it('decides an update by itself, where it stands', async () => {
    answers(anAdminReview({ reports: [], review: aReview({ updates: [update('held')] }) }));
    await open();
    expect(screen.getByText('Review · an update waits for you')).toBeTruthy();
    expect(screen.getByText('Nobody else sees this update until you decide.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Show this update'));
    await waitFor(() => expect(showReview).toHaveBeenCalledWith({}, EDIT_ID, 'The buoy is back.', UPDATE_ID));
    await fireEvent.press(screen.getByLabelText('Hide this update…'));
    await fireEvent.changeText(screen.getByLabelText('Your reason · @ana.m reads it'), 'Not about the site.');
    await fireEvent.press(screen.getByLabelText('Hide'));
    await waitFor(() => expect(hideReview).toHaveBeenCalledWith({}, EDIT_ID, { reason: 'Not about the site.', words: 'The buoy is back.', update: UPDATE_ID, reports: [] }));
  });

  it('shows a hidden update again, and offers nothing under a hidden review', async () => {
    answers(anAdminReview({ reports: [], review: aReview({ updates: [update('hidden', 'Off topic.')] }) }));
    await open();
    expect(screen.getByText('Hidden. They read: “Off topic.”')).toBeTruthy();
    expect(screen.queryByLabelText('Hide this update…')).toBeNull();
    await cleanup();
    answers(anAdminReview({ reports: [], review: aReview({ standing: at('hidden', 'No.'), updates: [update('held')] }) }));
    await open();
    expect(labels('Show this update', 'Hide this update…')).toEqual([]);
  });

  it('asks before it suspends, with the sentence about reviews, and says so after', async () => {
    answers(anAdminReview(), anAdminReview({ writer: { ...anAdminReview().writer!, suspendedAt: '2027-01-02T10:00:00Z' } }));
    await open();
    await fireEvent.press(screen.getByLabelText('Suspend diver…'));
    expect(screen.getByText('Suspend Ana M.?')).toBeTruthy();
    expect(screen.getByText(/Nobody reads their reviews until you reinstate them\. Their public places stay\.$/u)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Suspend'));
    await waitFor(() => expect(suspendDiver).toHaveBeenCalledWith({}, DIVER_ID, null));
    await waitFor(() => expect(screen.getByText('Its writer was suspended on 2 Jan, so nobody reads it.')).toBeTruthy());
    expect(screen.queryByLabelText('Suspend diver…')).toBeNull();
  });

  it('keeps the suspension’s dialog and the note when the server cannot be reached', async () => {
    (suspendDiver as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await open();
    await fireEvent.press(screen.getByLabelText('Suspend diver…'));
    await fireEvent.changeText(screen.getByLabelText('Your note · optional · only you read it'), 'Third time.');
    await fireEvent.press(screen.getByLabelText('Suspend'));
    await waitFor(() => expect(screen.getByText(/^Not suspended: /u)).toBeTruthy());
    expect(screen.getByDisplayValue('Third time.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Suspend'));
    await waitFor(() => expect(suspendDiver).toHaveBeenLastCalledWith({}, DIVER_ID, 'Third time.'));
    await waitFor(() => expect(screen.queryByText('Suspend Ana M.?')).toBeNull());
  });

  it('keeps an open dialog, and what it says, when the review is read again without the writer’s page', async () => {
    (fetchDiver as jest.Mock).mockReset();
    (fetchDiver as jest.Mock).mockResolvedValueOnce(aDiver({ name: 'Ana M.', username: 'ana.m' })).mockRejectedValue(new Error('offline'));
    let answer: (review: AdminReview) => void = () => undefined;
    (fetchReview as jest.Mock).mockReset();
    (fetchReview as jest.Mock)
      .mockResolvedValueOnce(anAdminReview())
      .mockReturnValueOnce(new Promise<AdminReview>((resolve) => (answer = resolve)))
      .mockResolvedValue(anAdminReview());
    await open();
    await fireEvent.press(screen.getByLabelText('Dismiss report'));
    await waitFor(() => expect(fetchReview).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByLabelText('Suspend diver…'));
    await act(async () => answer(anAdminReview()));
    expect(screen.getByText('Suspend Ana M.?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel'));
    (dismissReview as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await fireEvent.press(screen.getByLabelText('Dismiss report'));
    await waitFor(() => expect(screen.getByText(/^Not dismissed: /u)).toBeTruthy());
  });

  it('says that a held one was written again where an update had been hidden', async () => {
    answers(held({ heldBy: 'again' }));
    await open();
    expect(screen.getByText('Review · written again after you hid an update')).toBeTruthy();
  });

  it('can be decided when the writer’s page cannot be read, without the suspension', async () => {
    (fetchDiver as jest.Mock).mockRejectedValue(new Error('offline'));
    await open();
    expect(labels(...ALL)).toEqual(['Hide review…', 'Dismiss report']);
  });

  it('says when its place is not public, and when the review itself is gone', async () => {
    answers(anAdminReview({ place: { name: null, status: 'hidden' } }));
    await open();
    expect(screen.getByText('The place is not public now, so nobody reads the review there.')).toBeTruthy();
    expect(screen.getByText('Unnamed site')).toBeTruthy();
    await cleanup();
    (fetchReview as jest.Mock).mockReset().mockRejectedValue(refused('P0002'));
    const changed = jest.fn();
    await render(<Pane ctx={{ view: 'waiting', item: null, open: jest.fn(), goTo: jest.fn(), returned: 0, setCount: jest.fn(), version: 0, changed }} />);
    await waitFor(() => expect(screen.getByText('This review is gone. Its writer took it back.')).toBeTruthy());
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('speaks Czech', async () => {
    setActiveLanguage('cs');
    await open();
    expect(screen.getByText('Nahlášeno od @pat.b jako Něco jiného · před 3 hodinami')).toBeTruthy();
    expect(screen.getByText('Od @ana.m · 7 recenzí, dřív 1 skrytá')).toBeTruthy();
    expect(screen.getByLabelText('Skrýt recenzi…')).toBeTruthy();
    // The word the admin area already has for a report that needs nothing (#56).
    expect(screen.getByLabelText('Ponechat beze změny')).toBeTruthy();
  });

  it('has a report’s id for its note, so two empty ones do not collide', () => {
    expect(anAdminReview().reports[0]?.id).toBe(NOTE_ID);
  });
});
