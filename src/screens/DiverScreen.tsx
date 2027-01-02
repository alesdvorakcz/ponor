import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { FlatList, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MoreButton } from '../components/MoreButton';
import { OutlinePill } from '../components/OutlinePill';
import { PlaceDivesBack } from '../components/place/PlaceDivesPage';
import { PlacedReviewRow } from '../components/review/ReviewRows';
import { useReviewActions } from '../components/review/useReviewActions';
import { useUnitSystem } from '../db/useUnitSystem';
import { formatDiveCount, METADATA_SEPARATOR } from '../format/display';
import { reviewSignature } from '../format/reviewFormat';
import { useDiverPages } from '../hooks/useReviews';
import { t, useT } from '../i18n';
import { leaveTo } from '../navigation/leaveScreen';
import { firstParam } from '../navigation/placePick';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **A diver's page** (#43, strip 2 of board b43) — `/diver/[id]`, where the id is a review's: the name under any
 * review opens it. The name or the username, how many dives they have logged where they show it, and their reviews
 * with words, the newest first, each opening its place. No picture and no certifications.
 *
 * Reviews without words are not here: rated dives go out by themselves, and all of them together would be a list
 * of where somebody was, day by day. In the app alone; ponor.app has no such page.
 *
 * ⋯ blocks the diver, and the page is left, since nothing of theirs is read any more.
 */
export default function DiverScreen() {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const units = useUnitSystem();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = firstParam(params.id) ?? '';
  const diver = useDiverPages(id === '' ? undefined : id);
  const back = () => leaveTo('/search');
  // Only from in front: a block can be answered after the reader has gone on, and would take away another page.
  const focused = useIsFocused();
  const actions = useReviewActions({ scheme, place: null, onBlocked: focused ? back : undefined });

  const { head } = diver;
  const { who, at } = reviewSignature(head ?? { name: null, username: null });
  const meta =
    head === null
      ? []
      : [at, head.dives === null ? null : formatDiveCount(head.dives), t('review.diver.reviews', { count: head.count })].filter((part) => part !== null);

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <View style={styles.detailTopBar}>
        <PlaceDivesBack styles={styles} onPress={back} />
        {head !== null && (
          <View style={styles.detailTopActions}>
            <MoreButton scheme={scheme} label={t('review.diver.moreActions')} onPress={() => actions.open({ id, name: head.name, username: head.username })} />
          </View>
        )}
      </View>
      <FlatList
        style={styles.siteScroll}
        contentContainerStyle={[styles.siteDivesContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
        data={diver.rows}
        keyExtractor={(review) => review.id}
        ListHeaderComponent={
          head === null ? undefined : (
            <View style={styles.siteDivesHead}>
              <Text style={styles.siteHeading} accessibilityRole="header">
                {who}
              </Text>
              <Text style={styles.siteSummary}>{meta.join(METADATA_SEPARATOR)}</Text>
            </View>
          )
        }
        renderItem={({ item }) => <PlacedReviewRow review={item} scheme={scheme} units={units} />}
        onEndReached={diver.stuck ? undefined : diver.more}
        ListFooterComponent={
          diver.gone ? (
            <Text style={styles.siteSummary}>{t('review.diver.gone')}</Text>
          ) : diver.kind === 'failed' || diver.stuck ? (
            <View style={styles.reviewFailed}>
              <Text style={styles.reviewMeta}>{t(diver.stuck ? 'review.restFailed' : 'review.failed')}</Text>
              <OutlinePill label={t('map.tryAgain')} onPress={diver.stuck ? diver.more : diver.again} scheme={scheme} />
            </View>
          ) : undefined
        }
      />
      {actions.sheets}
    </View>
  );
}
