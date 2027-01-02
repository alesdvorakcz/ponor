import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { setActiveLanguage } from '../../i18n';
import { placeReviews, someonesReview } from '../../testing/reviewFixtures';
import { forgetReviewReports, reviewReported } from '../../cloud/reviewReports';
import { ReviewsSection } from './ReviewsSection';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const onMore = jest.fn();
const section = (data: ReturnType<typeof placeReviews> | null, over: Partial<React.ComponentProps<typeof ReviewsSection>> = {}) => (
  <ReviewsSection kind="site" id="s1" data={data} scheme="dark" units="metric" onMore={onMore} {...over} />
);

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  forgetReviewReports();
  jest.clearAllMocks();
});

describe('reviews on a place’s page', () => {
  it('draws nothing at all where nobody has said anything, or nothing came', async () => {
    await render(section(placeReviews()));
    expect(screen.toJSON()).toBeNull();
    await cleanup();
    await render(section(null));
    expect(screen.toJSON()).toBeNull();
  });

  it('has the average, those with words, and a row to all of them when there are more', async () => {
    await render(section(placeReviews({ rating: { average: 4.3, divers: 41 }, counts: { words: 24, stars: 31 }, reviews: [someonesReview(), someonesReview({ id: 'r2', name: null, username: 'petr_d' })] })));
    expect(screen.getByText('Reviews · 55')).toBeTruthy();
    expect(screen.getByLabelText('Rating, 4.3 / 5, 41 divers')).toBeTruthy();
    expect(screen.getAllByText('32.1 m · 21 °C · visibility 25 m · light current')).toHaveLength(2);
    await fireEvent.press(screen.getByText('All 55 reviews'));
    expect(router.push).toHaveBeenLastCalledWith('/site/s1/reviews');
  });

  it('has no such row when all of them stand there, the reader’s own counted', async () => {
    const mine = someonesReview({ id: 'me', standing: { state: 'public', hiddenReason: null, editableUntil: null } });
    await render(section(placeReviews({ counts: { words: 2, stars: 0 }, mine, reviews: [someonesReview()] })));
    expect(screen.queryByText(/^All /u)).toBeNull();
  });

  it('opens the writer by the review, and ⋯ tells the page which one', async () => {
    await render(section(placeReviews({ counts: { words: 1, stars: 0 }, reviews: [someonesReview()] })));
    await fireEvent.press(screen.getByRole('button', { name: 'Luca, @luca_blu' }));
    expect(router.push).toHaveBeenLastCalledWith('/diver/r1');
    await fireEvent.press(screen.getByLabelText('More about the review by Luca'));
    expect(onMore).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('opens nobody when neither name may be shown', async () => {
    await render(section(placeReviews({ counts: { words: 1, stars: 0 }, reviews: [someonesReview({ name: null, username: null })] })));
    expect(screen.getByText('A diver')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'A diver' })).toBeNull();
    expect(screen.getByLabelText('More about the review by A diver')).toBeTruthy();
  });

  it('has those without words as short rows, with the day first and no ⋯', async () => {
    await render(section(placeReviews({ counts: { words: 0, stars: 1 }, stars: [someonesReview({ words: null, rating: 4 })] })));
    expect(screen.getByText('14 Jun 2026 · 32.1 m · 21 °C · visibility 25 m · light current')).toBeTruthy();
    expect(screen.getByLabelText('4 / 5')).toBeTruthy();
    expect(screen.queryByLabelText(/^More about/u)).toBeNull();
  });

  it('puts the reader’s own first, and says when others do not read it and why', async () => {
    const own = (state: 'public' | 'held' | 'hidden', hiddenReason: string | null = null) =>
      placeReviews({ mine: someonesReview({ id: 'me', words: 'Mine.', standing: { state, hiddenReason, editableUntil: null } }) });
    await render(section(own('public')));
    expect(screen.getByText('Your review')).toBeTruthy();
    expect(screen.queryByLabelText(/^More about/u)).toBeNull();
    expect(screen.queryByText(/others/iu)).toBeNull();
    await cleanup();
    await render(section(own('held')));
    expect(screen.getByText('In review. Others see it once it’s checked.')).toBeTruthy();
    await cleanup();
    await render(section(own('hidden', 'Another wreck.')));
    expect(screen.getByText('Not shown to others: “Another wreck.”')).toBeTruthy();
  });

  it('says of the reader’s own updates which others do not read, each by itself', async () => {
    const update = (words: string, standing: { state: 'public' | 'held' | 'hidden'; hiddenReason: string | null }) => ({ id: words, day: '2026-08-02', words, rating: null, standing: { ...standing, editableUntil: null } });
    const mine = someonesReview({
      standing: { state: 'public', hiddenReason: null, editableUntil: null },
      updates: [update('One.', { state: 'public', hiddenReason: null }), update('Two.', { state: 'held', hiddenReason: null }), update('Three.', { state: 'hidden', hiddenReason: 'Off topic.' })],
    });
    await render(section(placeReviews({ mine })));
    expect(screen.getByText('In review. Others see this update once it’s checked.')).toBeTruthy();
    expect(screen.getByText('This update isn’t shown to others: “Off topic.”')).toBeTruthy();
    expect(screen.getAllByText(/others/iu)).toHaveLength(2);
    await cleanup();
    // The review hidden and its last update not: the line stands in the same place, and must not read the same.
    await render(section(placeReviews({ mine: { ...mine, standing: { state: 'hidden', hiddenReason: 'Off topic.', editableUntil: null }, updates: mine.updates.slice(0, 1) } })));
    expect(screen.getByText('Not shown to others: “Off topic.”')).toBeTruthy();
  });

  it('says that it was lost where it stood before, and asks again', async () => {
    const onAgain = jest.fn();
    await render(section(null, { onAgain }));
    expect(screen.getByText('The reviews couldn’t be loaded.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(onAgain).toHaveBeenCalledTimes(1);
  });

  it('has a centre’s four averages and the line about the numbers under its reviews', async () => {
    const data = placeReviews({
      rating: { average: 4.4, divers: 11 },
      aspects: { boat: { average: 3.9, divers: 7 }, guides: null, safety: { average: 4.6, divers: 6 }, value: null },
      counts: { words: 1, stars: 0 },
      reviews: [someonesReview({ maxDepthM: null, waterTempC: null, visibilityM: null, current: null, divesWith: 0 })],
    });
    await render(section(data, { kind: 'center', id: 'c1' }));
    expect(screen.getByLabelText('Boat and gear, 3.9 / 5')).toBeTruthy();
    expect(screen.getByLabelText('Safety, 4.6 / 5')).toBeTruthy();
    expect(screen.queryByLabelText(/^Guides/u)).toBeNull();
    expect(screen.getByText('no dive logged with them')).toBeTruthy();
    expect(screen.getByText(/^Each one says how many dives its writer logged/u)).toBeTruthy();
  });

  it('keeps the average alone under a plain heading, when it is from anonymous data', async () => {
    await render(section(placeReviews({ rating: { average: 4, divers: 3 } })));
    expect(screen.getByText('Reviews')).toBeTruthy();
    expect(screen.getByLabelText('Rating, 4.0 / 5, 3 divers')).toBeTruthy();
  });

  it('says under a review that its report went', async () => {
    await render(section(placeReviews({ counts: { words: 1, stars: 0 }, reviews: [someonesReview()] })));
    expect(screen.queryByText('Report sent. We’ll look at it.')).toBeNull();
    await act(async () => reviewReported('r1'));
    expect(screen.getByText('Report sent. We’ll look at it.')).toBeTruthy();
    // The logbook left the phone while the page was open.
    await act(async () => forgetReviewReports());
    expect(screen.queryByText('Report sent. We’ll look at it.')).toBeNull();
  });

  it('speaks Czech', async () => {
    setActiveLanguage('cs');
    await render(section(placeReviews({ rating: { average: 4.3, divers: 5 }, counts: { words: 24, stars: 0 }, reviews: [someonesReview({ updates: [{ id: null, day: '2026-08-02', words: 'Lano je uvolněné.', rating: null, standing: null }] })] })));
    expect(screen.getByLabelText('Hodnocení, 4,3 / 5, 5 potápěčů')).toBeTruthy();
    expect(screen.getByText('Doplněno 2. 8. 2026')).toBeTruthy();
    expect(screen.getByText('Všech 24 recenzí')).toBeTruthy();
  });
});
