import { useMemo } from 'react';
import { router } from 'expo-router';
import { FlatList, Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDiveRegions } from '../db/useDiveRegions';
import { useDiveSites } from '../db/useDiveSites';
import { catalogueUnreadable } from '../domain/logbook';
import { regionChoices, regionCounts, type RegionChoice } from '../domain/regions';
import { formatSiteCount } from '../format/display';
import { figureText } from '../format/units';
import { t, useT } from '../i18n';
import { backToSites } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **Regions** (`/regions`, #93 strip 8's pick A) — the page the Sites directory's *Region* pill opens:
 * *All* and the phone's whole count, then every region holding at least one of its places,
 * alphabetically, each with its count (`regionChoices`). Region names are shown as stored, in English
 * (§10).
 *
 * **A choice goes back, it does not push**: `router.dismissTo('/sites?region=<id>')` pops to the
 * directory underneath and hands it the region as its route param — the one owner of the filter, the
 * same link the site page's region line pushes — and *All* hands it an empty one. A cold deep link
 * with no directory beneath lands on a fresh one (dismissTo's own fallback is to replace). *Back*
 * changes nothing.
 *
 * Nothing is stated before both reads answer (§10), and a failed read says so in the catalogue's own
 * sentence rather than offering a list of nothing.
 */
export default function RegionsScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const catalogue = useDiveSites();
  const regions = useDiveRegions();

  const choices = useMemo(
    () => regionChoices(regions.regions, regionCounts(catalogue.sites)),
    [regions.regions, catalogue.sites],
  );
  const failed = catalogue.error !== undefined || regions.error !== undefined;
  const ready = !failed && catalogue.resolved && regions.resolved;

  const choose = (regionId: string) => router.dismissTo(`/sites?region=${encodeURIComponent(regionId)}`);

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <Pressable
        style={pressedStyle(styles, 'dim', styles.regionsBack)}
        onPress={backToSites}
        accessibilityRole="button"
        accessibilityLabel={t('back.anyLabel')}
      >
        <Text style={styles.regionsBackLabel}>{t('back.any')}</Text>
      </Pressable>
      <FlatList
        style={styles.siteScroll}
        data={ready ? choices : []}
        keyExtractor={(choice) => choice.id}
        ListHeaderComponent={
          <View>
            <Text style={styles.regionsHeading} accessibilityRole="header">
              {t('site.regions')}
            </Text>
            {failed && (
              <View style={styles.siteEmpty}>
                <Text style={styles.messageText}>{catalogueUnreadable()}</Text>
              </View>
            )}
            {ready && (
              <RegionRow
                name={t('site.regionAll')}
                count={catalogue.sites.length}
                all
                onPress={() => choose('')}
                styles={styles}
              />
            )}
          </View>
        }
        renderItem={({ item }: { item: RegionChoice }) => (
          <RegionRow name={item.name} count={item.count} onPress={() => choose(item.id)} styles={styles} />
        )}
        contentContainerStyle={[styles.pageColumn, { paddingBottom: screenBottomInset(insets.bottom) }]}
      />
    </View>
  );
}

/**
 * One line of the list: the name (*All* by weight, never by a hue) and its count, a muted mono
 * figure. The first, *All*, stands on no hairline; every region after it on its own. Announced as
 * the name and the count in words, `Red Sea: 318 sites`.
 */
function RegionRow({
  name,
  count,
  all = false,
  onPress,
  styles,
}: {
  name: string;
  count: number;
  all?: boolean;
  onPress: () => void;
  styles: Styles;
}) {
  return (
    <Pressable
      style={pressedStyle(styles, 'row', [styles.regionRow, !all && styles.regionRowRule])}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('field.labelValue', { label: name, value: formatSiteCount(count) })}
    >
      <Text style={[styles.regionRowName, all && styles.regionRowNameAll]}>{name}</Text>
      <Text style={styles.regionRowCount}>{figureText(count)}</Text>
    </Pressable>
  );
}
