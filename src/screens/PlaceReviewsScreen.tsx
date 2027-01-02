import { type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { FlatList, ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AllRow, RatingRows } from '../components/review/ReviewsSection';
import { OwnReview, ReviewRow, StarRow } from '../components/review/ReviewRows';
import { useReviewActions } from '../components/review/useReviewActions';
import { OutlinePill } from '../components/OutlinePill';
import { PlaceDivesBack } from '../components/place/PlaceDivesPage';
import { usePlaceRow } from '../db/usePlaceRow';
import { useUnitSystem } from '../db/useUnitSystem';
import { type PlaceKind } from '../domain/placePicker';
import { unnamedCenter, unnamedSite } from '../format/display';
import { usePlaceReviews, useReviewPages } from '../hooks/useReviews';
import { t, useT } from '../i18n';
import { backToPlace } from '../navigation/leaveScreen';
import { firstParam } from '../navigation/placePick';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/** How many of each kind the page of both shows before its row to all of them. */
export const REVIEWS_SHOWN = 10;

/**
 * **Every review of a place** (#43, strip 7 of board b43) — `/site/[id]/reviews` and `/center/[id]/reviews`, from
 * *All 55 reviews* on its page: the averages, the reader's own, then two parts, those with words and those
 * without, the newest of each and a row to all of it. `?part=words` and `?part=stars` are those rows' pages: one
 * list, read on as it is scrolled.
 *
 * Two parts and not one list, because a place many divers rate would bury the few who wrote something.
 */
export default function PlaceReviewsScreen({ kind }: { kind: PlaceKind }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const units = useUnitSystem();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string | string[]; part?: string | string[] }>();
  const id = firstParam(params.id) ?? '';
  const part = firstParam(params.part);
  const only = part === 'words' ? true : part === 'stars' ? false : null;

  const { place } = usePlaceRow(kind, id);
  const name = place?.name ?? (place === null ? null : kind === 'site' ? unnamedSite() : unnamedCenter());
  const both = usePlaceReviews(kind, only === null ? id : undefined, REVIEWS_SHOWN);
  const stars = useReviewPages(kind, only === null ? id : undefined, only === null ? false : null);
  const pages = useReviewPages(kind, id, only);
  const actions = useReviewActions({ scheme, place: name ?? '' });

  const title = t(only === null ? 'review.title' : only ? 'review.withWordsTitle' : 'review.withoutWordsTitle');
  const head = (
    <View style={styles.siteDivesHead}>
      <Text style={styles.siteHeading} accessibilityRole="header">
        {title}
      </Text>
      {name !== null && <Text style={styles.siteSummary}>{name}</Text>}
    </View>
  );
  const frame = (content: ReactNode) => (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <View style={styles.pageColumn}>
        <PlaceDivesBack styles={styles} onPress={() => backToPlace(kind, id)} />
      </View>
      {content}
      {actions.sheets}
    </View>
  );
  const bottom = { paddingBottom: screenBottomInset(insets.bottom) };
  const failed = (text: string, again: () => void) => (
    <View style={styles.reviewFailed}>
      <Text style={styles.reviewMeta}>{text}</Text>
      <OutlinePill label={t('map.tryAgain')} onPress={again} scheme={scheme} />
    </View>
  );

  if (only !== null) {
    return frame(
      <FlatList
        style={styles.siteScroll}
        contentContainerStyle={[styles.siteDivesContent, bottom]}
        data={pages.rows}
        keyExtractor={(review) => review.id}
        ListHeaderComponent={head}
        renderItem={({ item }) =>
          only ? <ReviewRow review={item} scheme={scheme} units={units} onMore={actions.open} /> : <StarRow review={item} scheme={scheme} units={units} />
        }
        onEndReached={pages.stuck ? undefined : pages.more}
        ListFooterComponent={
          pages.kind === 'failed'
            ? failed(t('review.failed'), pages.again)
            : pages.stuck
              ? failed(t('review.restFailed'), pages.more)
              : pages.kind === 'ready' && pages.rows.length === 0
                ? <Text style={styles.siteSummary}>{t('review.none')}</Text>
                : undefined
        }
      />,
    );
  }

  const data = both.kind === 'ready' ? both.data : null;
  const withoutWords = stars.rows.slice(0, REVIEWS_SHOWN);
  const all = (to: 'words' | 'stars') => router.push(`/${kind}/${id}/reviews?part=${to}`);
  // The reader's own stands over the list, so it is not among those a row would lead to.
  const own = data?.mine?.standing?.state === 'public' && data.mine.words !== null ? 1 : 0;
  const none = data !== null && data.mine === null && data.reviews.length === 0 && data.counts.stars === 0;
  return frame(
    <ScrollView style={styles.siteScroll} contentContainerStyle={[styles.siteDivesContent, bottom]}>
      {head}
      {both.kind === 'failed' &&
        failed(t('review.failed'), () => {
          both.again();
          if (stars.kind === 'failed') stars.again();
        })}
      {(none || (both.kind === 'ready' && data === null)) && <Text style={styles.siteSummary}>{t('review.none')}</Text>}
      {data !== null && (
        <>
          <RatingRows data={data} scheme={scheme} />
          {data.mine !== null && <OwnReview review={data.mine} scheme={scheme} units={units} />}
          {data.reviews.map((review) => (
            <ReviewRow key={review.id} review={review} scheme={scheme} units={units} onMore={actions.open} />
          ))}
          {data.reviews.length >= REVIEWS_SHOWN && data.counts.words > data.reviews.length + own && (
            <AllRow label={t('review.allWithWords', { count: data.counts.words })} onPress={() => all('words')} scheme={scheme} />
          )}
          {withoutWords.length > 0 && (
            <>
              <Text style={styles.siteSectionTitle}>{t('review.withoutWords', { count: data.counts.stars })}</Text>
              {withoutWords.map((review) => (
                <StarRow key={review.id} review={review} scheme={scheme} units={units} />
              ))}
              {(stars.rows.length > REVIEWS_SHOWN || stars.hasMore) && (
                <AllRow label={t('review.allWithoutWords', { count: data.counts.stars })} onPress={() => all('stars')} scheme={scheme} />
              )}
            </>
          )}
          {stars.kind === 'failed' && data.counts.stars > 0 && failed(t('review.restFailed'), stars.again)}
          {kind === 'center' && data.counts.words + data.counts.stars > 0 && <Text style={styles.reviewNote}>{t('review.centreNote')}</Text>}
        </>
      )}
    </ScrollView>,
  );
}
