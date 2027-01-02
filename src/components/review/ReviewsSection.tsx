import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { CENTRE_ASPECTS, type PlaceReviews } from '../../cloud/reviews';
import { type PlaceKind } from '../../domain/placePicker';
import { type UnitSystem } from '../../format/units';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { OutlinePill } from '../OutlinePill';
import { RowMark } from '../RowMark';
import { RatingRow } from './RatingRow';
import { OwnReview, ReviewRow, StarRow } from './ReviewRows';
import { type ReviewSubject } from './useReviewActions';

/** A row that opens a page, under the reviews a page shows (`allRow`). */
export function AllRow({ label, onPress, scheme }: { label: string; onPress: () => void; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  return (
    <Pressable style={pressedStyle(styles, 'row', styles.allRow)} onPress={onPress} accessibilityRole="button">
      <Text style={styles.allRowLabel}>{label}</Text>
      <RowMark kind="page" scheme={scheme} />
    </Pressable>
  );
}

/** What could not be loaded, and the pill that asks again. */
export function NotLoaded({ text, onAgain, scheme }: { text: string; onAgain: () => void; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  return (
    <View style={styles.reviewFailed}>
      <Text style={styles.reviewMeta}>{text}</Text>
      <OutlinePill label={t('map.tryAgain')} onPress={onAgain} scheme={scheme} />
    </View>
  );
}

/** The averages over a place's reviews: the rating with how many it is from, and a centre's four. */
export function RatingRows({ data, scheme }: { data: PlaceReviews; scheme: ColorScheme }) {
  return (
    <>
      {data.rating !== null && <RatingRow label={t('review.rating')} average={data.rating} divers scheme={scheme} />}
      {CENTRE_ASPECTS.map((aspect) => {
        const average = data.aspects[aspect];
        return average === null ? null : <RatingRow key={aspect} label={t(`review.aspect.${aspect}`)} average={average} scheme={scheme} />;
      })}
    </>
  );
}

/**
 * **Reviews on a place's page** (#43, strips 7 and 13 of board b43): the average, the reader's own, then the
 * newest with words. Those without words stand there only while nobody has written any, as short rows. A row
 * leads to the page of them all when there are more.
 *
 * **Nothing at all where there is nothing**: no heading, no invitation. An empty section on four thousand sites
 * would say that nobody is here. What could not be loaded is not mentioned either, since the page cannot know
 * that there was anything to load — but where it was on the page and the read after a block lost it (`onAgain`),
 * the section says so and asks again.
 */
export function ReviewsSection({
  kind,
  id,
  data,
  scheme,
  units,
  onMore,
  onAgain,
}: {
  kind: PlaceKind;
  id: string;
  data: PlaceReviews | null;
  scheme: ColorScheme;
  units: UnitSystem;
  onMore: (review: ReviewSubject) => void;
  /** Given when what stood here was lost by a later read. */
  onAgain?: () => void;
}) {
  const styles = useStyles(scheme);
  if (data === null) {
    if (onAgain === undefined) return null;
    return (
      <View>
        <Text style={styles.siteSectionTitle}>{t('review.title')}</Text>
        <NotLoaded text={t('review.failed')} onAgain={onAgain} scheme={scheme} />
      </View>
    );
  }
  const { counts, mine, reviews, stars } = data;
  const total = counts.words + counts.stars;
  if (total === 0 && mine === null && data.rating === null) return null;
  const own = mine !== null && mine.standing?.state === 'public' ? 1 : 0;
  const more = total > own + reviews.length + stars.length;
  return (
    <View>
      <Text style={styles.siteSectionTitle}>{total === 0 ? t('review.title') : t('review.titleCount', { count: total })}</Text>
      <RatingRows data={data} scheme={scheme} />
      {mine !== null && <OwnReview review={mine} scheme={scheme} units={units} />}
      {reviews.map((review) => (
        <ReviewRow key={review.id} review={review} scheme={scheme} units={units} onMore={onMore} />
      ))}
      {stars.map((review) => (
        <StarRow key={review.id} review={review} scheme={scheme} units={units} />
      ))}
      {more && <AllRow label={t('review.all', { count: total })} onPress={() => router.push(`/${kind}/${id}/reviews`)} scheme={scheme} />}
      {kind === 'center' && total > 0 && <Text style={styles.reviewNote}>{t('review.centreNote')}</Text>}
    </View>
  );
}
