import { useLocalSearchParams } from 'expo-router';

import ReviewReportScreen from '../../../screens/ReviewReportScreen';

/** `/review/[id]/report` — reporting a review (#43), from the ⋯ on it. **Nothing under `src/app/` carries a test.** */
export default function ReviewReportRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return <ReviewReportScreen id={id ?? ''} />;
}
