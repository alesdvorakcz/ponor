import PlaceReviewsScreen from '../../../screens/PlaceReviewsScreen';

/** `/site/[id]/reviews` — every review of a dive site (#43); `?part=` its one or other half. **Nothing under `src/app/` carries a test.** */
export default function SiteReviewsRoute() {
  return <PlaceReviewsScreen kind="site" />;
}
