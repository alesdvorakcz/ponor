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

/** The dots and the day on one line, heard as *4 / 5, 20 May 2026*; an update's says that it is one (*Update · 2 Jul 2026*), in ink. */
function Rated({ update = false, rating, day, scheme }: { update?: boolean; rating: number | null; day: string | null; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  const date = day === null ? null : formatDiveDate(day);
  const when = update ? (date === null ? t('review.update') : t('review.updateOn', { day: date })) : date;
  if (rating === null && when === null) return null;
  return (
    <View
      style={styles.reviewRated}
      accessible
      accessibilityLabel={[formatRating(rating), when].filter((part) => part !== null).join(', ')}
    >
      {rating !== null && <RatingDots rating={rating} scheme={scheme} />}
      {when !== null && <Text style={update ? styles.reviewUpdated : styles.reviewMeta}>{when}</Text>}
    </View>
  );
}

/** Who signs it: the name with the username beside it in mono, or the one of them there is. */
export function Signature({ review, scheme }: { review: Pick<Review, 'name' | 'username'>; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  const { who, at } = reviewSignature(review);
  return (
    <View style={styles.reviewSigned}>
      <Text style={styles.reviewName}>{who}</Text>
      {at !== null && <Text style={styles.reviewMeta}>{at}</Text>}
    </View>
  );
}

/** The mono line of what the dive was like, its depth first and in its band (§0.1); `day` leads it in a row without words. Nothing when there is nothing. */
export function FactsLine({ review, scheme, units, day = false }: { review: Review; scheme: ColorScheme; units: UnitSystem; day?: boolean }) {
  const styles = useStyles(scheme);
  const when = day && review.day !== null ? formatDiveDate(review.day) : null;
  const depth = formatDepth(review.maxDepthM, units);
  const facts = reviewFacts(review, units);
  if (when === null && depth === null && facts.length === 0) return null;
  return (
    <Text style={styles.reviewMeta}>
      {when}
      {when !== null && (depth !== null || facts.length > 0) ? METADATA_SEPARATOR : ''}
      {depth !== null && <Text style={[styles.reviewDepth, { color: depthColorOrNull(review.maxDepthM, scheme) ?? undefined }]}>{depth}</Text>}
      {depth !== null && facts.length > 0 ? METADATA_SEPARATOR : ''}
      {facts.join(METADATA_SEPARATOR)}
    </Text>
  );
}

/**
 * **One review** (#43): who wrote it, the rating and the day, the words, and the line of facts with the
 * depth in its band. Updates follow under it, each with its day. Only values: whoever puts it on a page
 * draws the card around it and the actions on it. `head` stands in the writer's place where the page has
 * another word for it: a name that opens their page, *Your review*, or the place on a diver's own page.
 * `underUpdate` is for the admin, who acts on an update by itself.
 */
export function ReviewCard({
  review,
  scheme,
  units,
  head,
  underUpdate,
}: {
  review: Review;
  scheme: ColorScheme;
  units: UnitSystem;
  head?: ReactNode;
  underUpdate?: (update: ReviewUpdate) => ReactNode;
}) {
  useT();
  const styles = useStyles(scheme);
  return (
    <View style={styles.reviewBody}>
      {head ?? <Signature review={review} scheme={scheme} />}
      <Rated rating={review.rating} day={review.day} scheme={scheme} />
      {review.words !== null && <Text style={styles.reviewWords}>{review.words}</Text>}
      <FactsLine review={review} scheme={scheme} units={units} />
      {review.updates.map((update, order) => (
        <View key={update.id ?? order} style={styles.reviewUpdate}>
          <Rated update rating={update.rating} day={update.day} scheme={scheme} />
          {update.words !== null && <Text style={styles.reviewWords}>{update.words}</Text>}
          {underUpdate?.(update)}
        </View>
      ))}
    </View>
  );
}
