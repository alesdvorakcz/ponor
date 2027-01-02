import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';

import { unblockDiver } from '../cloud/reviews';
import { reviewsChanged } from '../cloud/reviewsChanged';
import { useAuthSession } from '../cloud/useAuthSession';
import { aboutToReport, forgetReviewReports, useReportedReviews } from '../cloud/reviewReports';
import { useReviewActions } from '../components/review/useReviewActions';
import { queueReport } from '../db/reportQueue';
import { usePlaceRow } from '../db/usePlaceRow';
import { useBlocks, useDiverPages, usePlaceReviews, useReviewPages } from '../hooks/useReviews';
import { setActiveLanguage } from '../i18n';
import { doubleTap } from '../testing/doubleTap';
import { placeReviews, someonesReview } from '../testing/reviewFixtures';
import BlockedDiversScreen from './BlockedDiversScreen';
import DiverScreen from './DiverScreen';
import PlaceReviewsScreen, { REVIEWS_SHOWN } from './PlaceReviewsScreen';
import ReviewReportScreen from './ReviewReportScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
  useIsFocused: jest.fn(() => true),
}));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
jest.mock('../cloud/reviews', () => ({ ...jest.requireActual('../cloud/reviews'), unblockDiver: jest.fn() }));
jest.mock('../cloud/reviewsChanged', () => ({ reviewsChanged: jest.fn() }));
jest.mock('../components/review/useReviewActions', () => ({ useReviewActions: jest.fn() }));
jest.mock('../db/client', () => ({ db: {} }));
jest.mock('../db/usePlaceRow', () => ({ usePlaceRow: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
jest.mock('../db/reportQueue', () => ({ queueReport: jest.fn() }));
jest.mock('../hooks/useDiscardGuard', () => ({ useDiscardGuard: jest.fn(() => jest.fn()) }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
jest.mock('../hooks/useReviews', () => ({ usePlaceReviews: jest.fn(), useReviewPages: jest.fn(), useDiverPages: jest.fn(), useBlocks: jest.fn() }));

const params = (value: Record<string, string>) => (useLocalSearchParams as jest.Mock).mockReturnValue(value);
const pages = (rows: ReturnType<typeof someonesReview>[] = [], over: object = {}) => ({ kind: 'ready', gone: false, head: null, rows, more: jest.fn(), hasMore: false, stuck: false, again: jest.fn(), ...over });
const many = (n: number, over: object = {}) => Array.from({ length: n }, (_, i) => someonesReview({ id: `r${i}`, name: `Diver ${i}`, ...over }));
const ready = (data: unknown) => ({ kind: 'ready', data, again: jest.fn() });
const openActions = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  forgetReviewReports();
  (useAuthSession as jest.Mock).mockReturnValue({ session: { user: { id: 'me' } }, resolved: true });
  (useReviewActions as jest.Mock).mockReturnValue({ open: openActions, sheets: null });
  (usePlaceRow as jest.Mock).mockReturnValue({ place: { name: 'Vrak Teti' }, resolved: true });
  (usePlaceReviews as jest.Mock).mockReturnValue(ready(placeReviews()));
  (useReviewPages as jest.Mock).mockReturnValue(pages());
  params({ id: 's1' });
});
afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
});

describe('every review of a place', () => {
  it('has two parts, each with a row to all of it', async () => {
    (usePlaceReviews as jest.Mock).mockReturnValue(ready(placeReviews({ rating: { average: 4.3, divers: 41 }, counts: { words: 24, stars: 31 }, reviews: many(REVIEWS_SHOWN) })));
    (useReviewPages as jest.Mock).mockImplementation((_kind, _id, withWords) => (withWords === false ? pages(many(20, { words: null }), { hasMore: true }) : pages()));
    await render(<PlaceReviewsScreen kind="site" />);
    expect(screen.getByText('Reviews')).toBeTruthy();
    expect(screen.getByText('Vrak Teti')).toBeTruthy();
    expect(screen.getByText('Without words · 31')).toBeTruthy();
    await fireEvent.press(screen.getByText('All 24 with words'));
    expect(router.push).toHaveBeenLastCalledWith('/site/s1/reviews?part=words');
    await fireEvent.press(screen.getByText('All 31 without words'));
    expect(router.push).toHaveBeenLastCalledWith('/site/s1/reviews?part=stars');
  });

  it('needs no such rows while both parts stand there whole', async () => {
    (usePlaceReviews as jest.Mock).mockReturnValue(ready(placeReviews({ counts: { words: 1, stars: 1 }, reviews: many(1) })));
    (useReviewPages as jest.Mock).mockImplementation((_kind, _id, withWords) => (withWords === false ? pages([someonesReview({ id: 'x', words: null })]) : pages()));
    await render(<PlaceReviewsScreen kind="center" />);
    expect(screen.queryByText(/^All /u)).toBeNull();
    expect(screen.getByText(/^Each one says how many dives/u)).toBeTruthy();
  });

  it('reads one part on as it is scrolled, and offers the rest again when it stops', async () => {
    params({ id: 's1', part: 'words' });
    const more = jest.fn();
    (useReviewPages as jest.Mock).mockReturnValue(pages(many(2), { more, hasMore: true }));
    await render(<PlaceReviewsScreen kind="site" />);
    expect(screen.getByText('Reviews with words')).toBeTruthy();
    expect(usePlaceReviews).toHaveBeenCalledWith('site', undefined, REVIEWS_SHOWN);
    await fireEvent.press(screen.getByLabelText('More about the review by Diver 1'));
    expect(openActions).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
    (useReviewPages as jest.Mock).mockReturnValue(pages(many(2), { more, hasMore: true, stuck: true }));
    await screen.rerender(<PlaceReviewsScreen kind="site" />);
    more.mockClear();
    expect(screen.getByText('The rest couldn’t be loaded.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(more).toHaveBeenCalledTimes(1);
  });

  it('asks for both halves again, and says when only those without words did not come', async () => {
    const both = jest.fn();
    const stars = jest.fn();
    (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'failed', again: both });
    (useReviewPages as jest.Mock).mockImplementation((_kind, _id, withWords) => (withWords === false ? pages([], { kind: 'failed', again: stars }) : pages()));
    await render(<PlaceReviewsScreen kind="site" />);
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect([both.mock.calls.length, stars.mock.calls.length]).toEqual([1, 1]);
    (usePlaceReviews as jest.Mock).mockReturnValue(ready(placeReviews({ counts: { words: 0, stars: 2 } })));
    await screen.rerender(<PlaceReviewsScreen kind="site" />);
    expect(screen.getByText('The rest couldn’t be loaded.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(stars).toHaveBeenCalledTimes(2);
  });

  it('has no row to the same ten when the one more is the reader’s own', async () => {
    const mine = someonesReview({ id: 'me', standing: { state: 'public', hiddenReason: null, editableUntil: null } });
    (usePlaceReviews as jest.Mock).mockReturnValue(ready(placeReviews({ counts: { words: 11, stars: 0 }, mine, reviews: many(REVIEWS_SHOWN) })));
    await render(<PlaceReviewsScreen kind="site" />);
    expect(screen.queryByText(/^All /u)).toBeNull();
  });

  it('says that nothing came, with a way to ask again, and that there is none when there is none', async () => {
    const again = jest.fn();
    (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'failed', again });
    await render(<PlaceReviewsScreen kind="site" />);
    expect(screen.getByText('The reviews couldn’t be loaded.')).toBeTruthy();
    expect(screen.queryByText('No reviews yet.')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(again).toHaveBeenCalledTimes(1);
    await cleanup();
    (usePlaceReviews as jest.Mock).mockReturnValue(ready(null));
    await render(<PlaceReviewsScreen kind="site" />);
    expect(screen.getByText('No reviews yet.')).toBeTruthy();
  });
});

describe('a diver’s page', () => {
  const placed = (over: object = {}) => ({ ...someonesReview(), place: { kind: 'center', id: 'c1', name: 'Nautica Vis' }, ...over });

  it('has who they are, their dives and their reviews, each opening its place', async () => {
    params({ id: 'r1' });
    (useDiverPages as jest.Mock).mockReturnValue(pages([placed() as never], { head: { name: 'Marek H.', username: 'marek.h', dives: 214, count: 12 } }));
    await render(<DiverScreen />);
    expect(screen.getByRole('header')).toHaveTextContent('Marek H.');
    expect(screen.getByText('@marek.h · 214 dives · 12 reviews with words')).toBeTruthy();
    await fireEvent.press(screen.getByText('Nautica Vis'));
    expect(router.push).toHaveBeenLastCalledWith('/center/c1');
    await fireEvent.press(screen.getByLabelText('More about this diver'));
    expect(openActions).toHaveBeenCalledWith({ id: 'r1', name: 'Marek H.', username: 'marek.h' });
  });

  it('leaves out the dives of one who does not show them, and leaves the page once they are blocked', async () => {
    (useDiverPages as jest.Mock).mockReturnValue(pages([], { head: { name: null, username: 'marek.h', dives: null, count: 1 } }));
    await render(<DiverScreen />);
    expect(screen.getByRole('header')).toHaveTextContent('@marek.h');
    expect(screen.getByText('1 review with words')).toBeTruthy();
    const { place, onBlocked } = (useReviewActions as jest.Mock).mock.lastCall[0];
    expect(place).toBeNull();
    onBlocked();
    expect(router.back).toHaveBeenCalledTimes(1);
    // With another page over it there is nothing to leave.
    (useIsFocused as jest.Mock).mockReturnValueOnce(false);
    await screen.rerender(<DiverScreen />);
    expect((useReviewActions as jest.Mock).mock.lastCall[0].onBlocked).toBeUndefined();
  });

  it('says so when it is gone or could not be loaded, with no ⋯', async () => {
    (useDiverPages as jest.Mock).mockReturnValue(pages([], { gone: true }));
    await render(<DiverScreen />);
    expect(screen.getByText('There is nothing to read here any more.')).toBeTruthy();
    expect(screen.queryByLabelText('More about this diver')).toBeNull();
    await cleanup();
    (useDiverPages as jest.Mock).mockReturnValue(pages([], { kind: 'failed' }));
    await render(<DiverScreen />);
    expect(screen.getByText('The reviews couldn’t be loaded.')).toBeTruthy();
  });
});

describe('reporting a review', () => {
  it('queues it under the review’s id, says so at the review, and goes back', async () => {
    (queueReport as jest.Mock).mockResolvedValue('q1');
    aboutToReport(someonesReview(), 'Vrak Teti');
    let sent: ReadonlySet<string> = new Set();
    const Sent = () => ((sent = useReportedReviews()), null);
    await render(
      <>
        <ReviewReportScreen id="r1" />
        <Sent />
      </>,
    );
    expect(screen.getByText('Report this review')).toBeTruthy();
    expect(screen.getByText('Luca · @luca_blu')).toBeTruthy();
    expect(screen.getByText('Vrak Teti')).toBeTruthy();
    expect(screen.getByText('You only disagree with it? Write your own.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Personal details'));
    await doubleTap(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(queueReport).toHaveBeenCalledTimes(1);
    expect(queueReport).toHaveBeenCalledWith({}, { kind: 'review', placeId: 'r1', reason: 'personal', note: null });
    expect([...sent]).toEqual(['r1']);
  });

  it('says where to open it from after a reload', async () => {
    await render(<ReviewReportScreen id="r1" />);
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull();
    expect(screen.getByText('Open the report again from the review itself.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Leave without saving'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

describe('blocked divers', () => {
  const marek = { id: 'b1', name: 'Marek H.', username: 'marek.h' };

  it('lets one back at once and tells every page', async () => {
    (useBlocks as jest.Mock).mockReturnValue(ready([marek]));
    (unblockDiver as jest.Mock).mockResolvedValue(undefined);
    await render(<BlockedDiversScreen />);
    expect(screen.getByText('You don’t see what they write. They aren’t told.')).toBeTruthy();
    expect(screen.getByText('@marek.h')).toBeTruthy();
    await doubleTap(screen.getByLabelText('Unblock Marek H.'));
    await waitFor(() => expect(reviewsChanged).toHaveBeenCalledTimes(1));
    expect(unblockDiver).toHaveBeenCalledTimes(1);
    expect(unblockDiver).toHaveBeenCalledWith({}, 'b1');
    // Gone at once, though the list as last read still has them.
    expect(screen.queryByText('@marek.h')).toBeNull();
    expect(screen.getByText('You block nobody.')).toBeTruthy();
  });

  it('says so when it did not go through', async () => {
    (useBlocks as jest.Mock).mockReturnValue(ready([marek]));
    (unblockDiver as jest.Mock).mockRejectedValue(new Error('offline'));
    await render(<BlockedDiversScreen />);
    await fireEvent.press(screen.getByLabelText('Unblock Marek H.'));
    await waitFor(() => expect(screen.getByText('Not unblocked: the server couldn’t be reached.')).toBeTruthy());
    expect(reviewsChanged).not.toHaveBeenCalled();
  });

  it('has nobody for a guest, and asks again when the list did not come', async () => {
    (useAuthSession as jest.Mock).mockReturnValue({ session: null, resolved: true });
    (useBlocks as jest.Mock).mockReturnValue({ kind: 'loading', again: jest.fn() });
    await render(<BlockedDiversScreen />);
    expect(screen.getByText('You block nobody.')).toBeTruthy();
    await cleanup();
    (useAuthSession as jest.Mock).mockReturnValue({ session: { user: { id: 'me' } }, resolved: true });
    const again = jest.fn();
    (useBlocks as jest.Mock).mockReturnValue({ kind: 'failed', again });
    await render(<BlockedDiversScreen />);
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(again).toHaveBeenCalledTimes(1);
  });
});
