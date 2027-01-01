import { Text, useWindowDimensions, View } from 'react-native';

import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';

interface TripHeaderProps {
  /** The trip's place (`Trip.title` from domain/trips.ts). */
  title: string;
  /** The trip's `Trip.dateRange` (`'16 Aug 2026'`, `'16–18 Aug 2026'`, `'30 Nov – 1 Dec 2026'`),
   * in the header's one trailing slot. Empty omits it. */
  trailing: string;
  scheme: ColorScheme;
}

/**
 * Section header for the Dives list (DESIGN.md §3): a trip's place and date range. It scrolls
 * with the list rather than sticking (§10, M1k): a sticky one parks under the capsule that
 * floats beside the title for a whole trip's scroll extent, and the trailing slot below is
 * exactly what that covered — `…16`. DivesScreen.tsx owns that decision; this component draws
 * the header either way.
 *
 * A trip is an archive heading, so it takes §0.6's "uppercase, tracked, muted" formula. It used
 * to have a sibling, "Up next", in full ink above the planned dives; planned dives are gone
 * (#40) and with them the variant — every section on this list is a trip.
 *
 * `trailing` renders only when non-empty. An empty slot would sit exactly where a real date
 * range goes and read, at a glance, as a value that failed to load rather than a trip that
 * genuinely has none — the same reasoning `DepthValue` gives for omitting rather than
 * placeholding.
 *
 * `title` has no line cap: DESIGN.md §0.5 — Czech runs 20–30% longer than English, so a
 * site name wraps to a second line rather than truncating. The date range moves under it when it would
 * leave the title too little of the row, which is mostly at a large text size (`tripHeader`, #98). What
 * is too little grows with the text: a width that stayed put would hold fewer and fewer letters, and the
 * name would break inside a word. **At a large text size they are always under it, at the leading edge**
 * (#261), as every row's value is (#200).
 */
export function TripHeader({ title, trailing, scheme }: TripHeaderProps) {
  const styles = useStyles(scheme);
  const { fontScale } = useWindowDimensions();
  const largeText = useLargeText();
  return (
    <View style={styles.tripHeader}>
      <Text style={[styles.tripTitle, !largeText && { flexBasis: styles.tripTitle.flexBasis * fontScale }]}>{title}</Text>
      {trailing !== '' && <Text style={styles.tripDateRange}>{trailing}</Text>}
    </View>
  );
}
