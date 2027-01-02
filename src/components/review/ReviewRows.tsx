import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { type PlacedReview, type Review, type ReviewStanding } from '../../cloud/reviews';
import { unnamedCenter, unnamedSite } from '../../format/display';
import { reviewSignature } from '../../format/reviewFormat';
import { type UnitSystem } from '../../format/units';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { REVIEW_LINE_HIT_SLOP } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { MoreButton } from '../MoreButton';
import { RatingDots } from '../RatingDots';
import { FactsLine, ReviewCard, Signature } from '../ReviewCard';
import { RowMark } from '../RowMark';
import { useReportedReviews } from '../../cloud/reviewReports';

interface RowProps {
  review: Review;
  scheme: ColorScheme;
  units: UnitSystem;
}

/** The writer's name as a press to their page, ending in the small ›. Nobody to open when neither name may be shown, and then it is only words. */
function Writer({ review, scheme }: { review: Review; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  const { who, at } = reviewSignature(review);
  if (review.name === null && review.username === null) return <Signature review={review} scheme={scheme} />;
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.reviewWriter)}
      hitSlop={REVIEW_LINE_HIT_SLOP}
      onPress={() => router.push(`/diver/${review.id}`)}
      accessibilityRole="button"
      accessibilityLabel={[who, at].filter((part) => part !== null).join(', ')}
      accessibilityHint={t('review.openWriter')}
    >
      <Signature review={review} scheme={scheme} />
      <RowMark kind="page" size="line" scheme={scheme} />
    </Pressable>
  );
}

/** **A review with words, as a row of a page** (#43, strip 7): its writer, ⋯, and all it says. */
export function ReviewRow({ review, scheme, units, onMore }: RowProps & { onMore: (review: Review) => void }) {
  const styles = useStyles(scheme);
  const reported = useReportedReviews().has(review.id);
  return (
    <View style={styles.reviewItem}>
      <ReviewCard
        review={review}
        scheme={scheme}
        units={units}
        head={
          <View style={styles.reviewItemHead}>
            <Writer review={review} scheme={scheme} />
            <View style={styles.reviewItemMore}>
              <MoreButton scheme={scheme} label={t('review.moreActions', { who: reviewSignature(review).who })} onPress={() => onMore(review)} />
            </View>
          </View>
        }
      />
      {reported && <Text style={styles.reviewSent}>{t('review.sent')}</Text>}
    </View>
  );
}

/** **A review without words** (#43): two lines, so that stars alone never crowd out what somebody wrote. */
export function StarRow({ review, scheme, units }: RowProps) {
  const styles = useStyles(scheme);
  return (
    <View style={styles.reviewStarRow}>
      <View style={styles.reviewItemHead}>
        <Writer review={review} scheme={scheme} />
        <View accessible accessibilityLabel={`${review.rating} / 5`}>
          <RatingDots rating={review.rating} scheme={scheme} />
        </View>
      </View>
      <FactsLine review={review} scheme={scheme} units={units} day />
    </View>
  );
}

/** Why others do not read what its writer sees here, with the admin's reason; nothing where they do. An update's says that it is the update: it stands right where the review's own line does. */
function standingLine(standing: ReviewStanding | null, update = false): string | null {
  if (standing === null || standing.state === 'public') return null;
  if (standing.state === 'held') return t(update ? 'review.standing.heldUpdate' : 'review.standing.held');
  const { hiddenReason: reason } = standing;
  if (reason === null) return t(update ? 'review.standing.hiddenUpdatePlain' : 'review.standing.hiddenPlain');
  return t(update ? 'review.standing.hiddenUpdate' : 'review.standing.hidden', { reason });
}

/**
 * **The reader's own, before the others** (#43, strip 7): in the dark theme an ink frame and an ink label, in the
 * light one a plain card (the owner's pick). One that others do not read says so, and with the admin's reason
 * when it was hidden; an update under it the same, by itself. Changing it comes with writing one.
 */
export function OwnReview({ review, scheme, units }: RowProps) {
  const styles = useStyles(scheme);
  const dark = scheme === 'dark';
  const standing = standingLine(review.standing);
  return (
    <View style={styles.reviewOwnBox}>
      <View style={[styles.reviewOwn, dark && styles.reviewOwnFramed]}>
        <ReviewCard
          review={review}
          scheme={scheme}
          units={units}
          underUpdate={(update) => {
            const line = standingLine(update.standing, true);
            return line === null ? null : <Text style={styles.reviewUpdated}>{line}</Text>;
          }}
          head={<Text style={[styles.reviewOwnLabel, dark && styles.reviewOwnLabelInked]}>{t('review.yours')}</Text>}
        />
        {standing !== null && <Text style={styles.reviewUpdated}>{standing}</Text>}
      </View>
    </View>
  );
}

/** **A review on its writer's page** (#43, strip 2): the place leads it and opens, since the page already says whose it is. */
export function PlacedReviewRow({ review, scheme, units }: { review: PlacedReview; scheme: ColorScheme; units: UnitSystem }) {
  const styles = useStyles(scheme);
  const { kind, id, name } = review.place;
  const shown = name ?? (kind === 'center' ? unnamedCenter() : unnamedSite());
  return (
    <View style={styles.reviewItem}>
      <ReviewCard
        review={review}
        scheme={scheme}
        units={units}
        head={
          <Pressable
            style={pressedStyle(styles, 'dim', styles.reviewPlaceRow)}
            hitSlop={REVIEW_LINE_HIT_SLOP}
            onPress={() => router.push(`/${kind}/${id}`)}
            accessibilityRole="button"
            accessibilityHint={t('review.openPlace')}
          >
            <Text style={[styles.reviewName, styles.reviewPlaceName]}>{shown}</Text>
            <RowMark kind="page" scheme={scheme} />
          </Pressable>
        }
      />
    </View>
  );
}
