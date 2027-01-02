import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import type { Review, ReviewUpdate } from '../cloud/reviews';
import { formatDepth, formatDiveDate, formatRating, METADATA_SEPARATOR } from '../format/display';
import { reviewFacts, reviewSignature } from '../format/reviewFormat';
import type { UnitSystem } from '../format/units';
import { t, useT } from '../i18n';
import { depthColorOrNull } from '../theme/depth';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { RatingDots } from './RatingDots';

/** The dots and the day on one line, heard as *4 / 5, 20 May 2026*; an update says first that it is one. */
function Rated({ label, rating, day, scheme }: { label?: string; rating: number | null; day: string | null; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  const when = [...(label === undefined ? [] : [label]), ...(day === null ? [] : [formatDiveDate(day)])];
  if (rating === null && when.length === 0) return null;
  return (
    <View
      style={styles.reviewRated}
      accessible
      accessibilityLabel={[formatRating(rating), ...when].filter((part) => part !== null).join(', ')}
    >
      {rating !== null && <RatingDots rating={rating} scheme={scheme} />}
      {when.length > 0 && <Text style={styles.reviewMeta}>{when.join(METADATA_SEPARATOR)}</Text>}
    </View>
  );
}

/**
 * **One review** (#43): who wrote it, the rating and the day, the words, and the line of facts with the
 * depth in its band. Updates follow under it, each with its day. Only values: whoever puts it on a page
 * draws the card around it and the actions on it. `underUpdate` is for the admin, who acts on an update
 * by itself.
 */
export function ReviewCard({
  review,
  scheme,
  units,
  underUpdate,
}: {
  review: Review;
  scheme: ColorScheme;
  units: UnitSystem;
  underUpdate?: (update: ReviewUpdate) => ReactNode;
}) {
  useT();
  const styles = useStyles(scheme);
  const { who, at } = reviewSignature(review);
  const depth = formatDepth(review.maxDepthM, units);
  const facts = reviewFacts(review, units);
  return (
    <View style={styles.reviewBody}>
      <View style={styles.reviewSigned}>
        <Text style={styles.reviewName}>{who}</Text>
        {at !== null && <Text style={styles.reviewMeta}>{at}</Text>}
      </View>
      <Rated rating={review.rating} day={review.day} scheme={scheme} />
      {review.words !== null && <Text style={styles.reviewWords}>{review.words}</Text>}
      {(depth !== null || facts.length > 0) && (
        <Text style={styles.reviewMeta}>
          {depth !== null && <Text style={[styles.reviewDepth, { color: depthColorOrNull(review.maxDepthM, scheme) ?? undefined }]}>{depth}</Text>}
          {depth !== null && facts.length > 0 ? METADATA_SEPARATOR : ''}
          {facts.join(METADATA_SEPARATOR)}
        </Text>
      )}
      {review.updates.map((update, order) => (
        <View key={update.id ?? order} style={styles.reviewUpdate}>
          <Rated label={t('review.update')} rating={update.rating} day={update.day} scheme={scheme} />
          {update.words !== null && <Text style={styles.reviewWords}>{update.words}</Text>}
          {underUpdate?.(update)}
        </View>
      ))}
    </View>
  );
}
