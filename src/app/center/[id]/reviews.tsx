import PlaceReviewsScreen from '../../../screens/PlaceReviewsScreen';

/** `/center/[id]/reviews` — every review of a dive centre (#43); `?part=` its one or other half. **Nothing under `src/app/` carries a test.** */
export default function CenterReviewsRoute() {
  return <PlaceReviewsScreen kind="center" />;
}
