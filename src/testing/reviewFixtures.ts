import type { PlaceReviews, Review, SiteFigures } from '../cloud/reviews';

/** A review as another diver's phone gets it (#43): invented, like every diver in these suites. */
export function someonesReview(over: Partial<Review> = {}): Review {
  return {
    id: 'r1',
    name: 'Luca',
    username: 'luca_blu',
    day: '2026-06-14',
    rating: 5,
    words: 'The mooring line takes you to the bow.',
    maxDepthM: 32.1,
    waterTempC: 21,
    visibility: null,
    visibilityM: 25,
    waves: null,
    current: 1,
    surge: null,
    weather: null,
    boat: null,
    guides: null,
    safety: null,
    value: null,
    divesWith: null,
    updates: [],
    standing: null,
    ...over,
  };
}

export const NO_FIGURES: SiteFigures = { visibilityM: null, visibility: null, current: null, waterTempC: null, waterByMonth: null };

export function placeReviews(over: Partial<PlaceReviews> = {}): PlaceReviews {
  return {
    rating: null,
    site: NO_FIGURES,
    aspects: { boat: null, guides: null, safety: null, value: null },
    counts: { words: 0, stars: 0 },
    mine: null,
    reviews: [],
    stars: [],
    ...over,
  };
}
